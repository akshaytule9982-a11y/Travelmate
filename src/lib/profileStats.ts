import { deleteDoc, doc } from 'firebase/firestore'
import { supabase } from './supabase'
import { BadgeRecord, SEED_BADGES } from '../services/badges'
import { inferCountryFromTrip } from './countries'
import { resolveTripCoverImage } from './destinationCovers'
import { BLUEPRINT_LIMITS, auth, db } from './firebase'
import { getAccurateTripDistanceKm } from './geoDistance'
import {
  COMPLETED_TRIPS_KEY,
  LEGACY_TRIPS_KEY,
  ONGOING_TRIPS_KEY,
  POLAR_TRIPS_KEY,
  USER_TRIPS_LEGACY_KEY,
  belongsToActiveUser,
  getDeletedTripsStorageKey,
  getTripDedupeKey,
  getTripMatchTokens,
  isCompletedTripStatus,
  loadUnifiedOngoingTrips,
  loadUnifiedUserCompletedTrips,
} from './tripStorage'
import { isFirebaseAccountEligibleForFirestore } from './userSync'

export interface ProfileStats {
  totalTrips: number
  completed: number
  upcoming: number
  countries: number
  visitedCountries: string[]
  cities: number
  totalKm: number
  totalDays: number
  mountainTrips: number
  templeTrips: number
  trips: any[]
}

const USER_BADGES_STORAGE_KEY = 'travelmate_user_badges_v1'
const SAVED_TRIPS_STORAGE_KEY = 'travelmate_saved_trips_v1'

function getBadgesStorageKey(userId: string): string {
  return userId && userId !== 'guest' ? `${USER_BADGES_STORAGE_KEY}_${userId}` : USER_BADGES_STORAGE_KEY
}

function getSavedTripsStorageKey(userId: string): string {
  return userId && userId !== 'guest' ? `${SAVED_TRIPS_STORAGE_KEY}_${userId}` : SAVED_TRIPS_STORAGE_KEY
}

function getTripKey(t: any): string {
  return getTripDedupeKey(t)
}

function loadDeletedTripKeys(userId: string): Set<string> {
  try {
    const raw = localStorage.getItem(getDeletedTripsStorageKey(userId))
    const arr = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(arr) ? arr.map((x) => String(x).toLowerCase().trim()) : [])
  } catch {
    return new Set()
  }
}

const MOUNTAIN_RE = /mountain|himalaya|alps|alpine|trek|pass|peak|hill|kedarnath|ladakh|leh|manali|shimla|spiti|kasol|zermatt|matterhorn|swiss|munnar|ooty|mussoorie|nainital|kashmir|gangtok|darjeeling|tawang|fuji/i
const TEMPLE_RE = /temple|shrine|mandir|yatra|dham|kedarnath|badrinath|varanasi|tirupati|meiji|senso-?ji|kinkaku|fushimi|torii|golden temple|jakhoo|spiritual|somnath|rameshwaram|dwarka|mahakal|ujjain/i

function isSupabaseConfigured(): boolean {
  const url = import.meta.env.VITE_SUPABASE_URL || ''
  return Boolean(url && !url.includes('placeholder.supabase.co'))
}

function isUuid(val?: string): boolean {
  return Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val))
}

function extractKm(trip: any): number {
  return getAccurateTripDistanceKm(trip)
}

function extractDays(trip: any): number {
  const num = Number(trip?.duration_days ?? trip?.daysCount ?? (typeof trip?.days === 'number' ? trip.days : 0))
  if (Number.isFinite(num) && num > 0) return Math.round(num)
  if (Array.isArray(trip?.days) && trip.days.length > 0) return trip.days.length
  if (Array.isArray(trip?.itinerary) && trip.itinerary.length > 0) return trip.itinerary.length
  if (typeof trip?.duration === 'string') {
    const m = trip.duration.match(/(\d+)/)
    if (m) return parseInt(m[1], 10) || 0
  }
  return 0
}

function normalizeTrip(raw: any, defaultStatus: string = 'Ongoing'): any {
  const statusRaw = String(raw?.status || defaultStatus || 'Ongoing').trim()
  const lower = statusRaw.toLowerCase()
  const status =
    lower === 'completed'
      ? 'Completed'
      : lower === 'planning' || lower === 'planned'
        ? 'Planning'
        : lower === 'upcoming'
          ? 'Upcoming'
          : 'Ongoing'

  const resolvedCover = resolveTripCoverImage(raw)

  return {
    ...raw,
    status,
    country: inferCountryFromTrip(raw),
    destination: String(raw?.destination || raw?.name || raw?.title || '').trim(),
    cover_url: resolvedCover,
    coverImage: resolvedCover,
    total_distance_km: extractKm(raw),
    duration_days: extractDays(raw),
    start_date: raw?.start_date || raw?.startDate || raw?.completedAt || raw?.savedAt || raw?.created_at,
    end_date: raw?.end_date || raw?.endDate,
  }
}

function loadLocalTrips(userId: string, deletedKeys: Set<string>): any[] {
  const userCompleted = loadUnifiedUserCompletedTrips(userId)
  const ongoing = loadUnifiedOngoingTrips(userId)

  const list: any[] = []
  const seen = new Set<string>()
  const ongoingTokens = new Set<string>()

  ongoing.forEach((t) => {
    getTripMatchTokens(t).forEach((tok) => ongoingTokens.add(tok))
  })

  const pushUnique = (t: any, defaultStatus: 'Completed' | 'Ongoing', isCompletedBucket: boolean) => {
    if (!t) return
    const tokens = getTripMatchTokens(t)
    const key = getTripKey(t)
    if (!key || tokens.some((tok) => seen.has(tok) || deletedKeys.has(tok))) return
    if (isCompletedBucket) {
      if (tokens.some((tok) => ongoingTokens.has(tok))) return
    }
    const norm = normalizeTrip(
      { ...t, status: isCompletedBucket ? 'Completed' : isCompletedTripStatus(t?.status) ? 'Ongoing' : t?.status || defaultStatus },
      defaultStatus
    )
    tokens.forEach((tok) => seen.add(tok))
    list.push(norm)
  }

  userCompleted.forEach((t) => pushUnique(t, 'Completed', true))
  ongoing.forEach((t) => pushUnique(t, 'Ongoing', false))

  return list
}

export async function deleteUserTrip(userId: string, trip: any): Promise<void> {
  const tripObj = typeof trip === 'string' ? { id: trip } : trip
  const key = getTripKey(tripObj)
  const targetTokens = new Set(getTripMatchTokens(tripObj))
  const rawId = tripObj?.id ? String(tripObj.id).trim() : ''

  if (key || targetTokens.size > 0) {
    const deleted = loadDeletedTripKeys(userId)
    if (key) deleted.add(key)
    targetTokens.forEach((tok) => deleted.add(tok))
    try {
      localStorage.setItem(getDeletedTripsStorageKey(userId), JSON.stringify(Array.from(deleted)))
    } catch {}
  }

  const filterOut = (storageKey: string) => {
    try {
      const raw = localStorage.getItem(storageKey)
      if (!raw) return
      const arr = JSON.parse(raw)
      if (!Array.isArray(arr)) return
      const filtered = arr.filter((item) => {
        if (!belongsToActiveUser(item, userId)) return true
        const itemTokens = getTripMatchTokens(item)
        return !itemTokens.some((tok) => targetTokens.has(tok))
      })
      localStorage.setItem(storageKey, JSON.stringify(filtered))
    } catch {}
  }

  filterOut(COMPLETED_TRIPS_KEY)
  filterOut(ONGOING_TRIPS_KEY)
  filterOut(LEGACY_TRIPS_KEY)
  filterOut(POLAR_TRIPS_KEY)
  filterOut(USER_TRIPS_LEGACY_KEY)

  try {
    const savedKey = getSavedTripsStorageKey(userId)
    const savedRaw = localStorage.getItem(savedKey)
    if (savedRaw) {
      const savedArr = JSON.parse(savedRaw)
      if (Array.isArray(savedArr)) {
        const filteredSaved = savedArr.filter((id) => {
          const s = String(id).toLowerCase().trim()
          return !targetTokens.has(s) && (!rawId || s !== rawId.toLowerCase())
        })
        localStorage.setItem(savedKey, JSON.stringify(filteredSaved))
      }
    }
  } catch {}

  const fbUser = auth.currentUser
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(fbUser.uid) &&
    BLUEPRINT_LIMITS.idPattern.test(rawId) &&
    (userId === fbUser.uid || !tripObj?.ownerId || String(tripObj.ownerId) === fbUser.uid)
  ) {
    try {
      await deleteDoc(doc(db, 'users', fbUser.uid, 'trips', rawId))
    } catch {}
  }

  if (isSupabaseConfigured() && isUuid(userId) && rawId && isUuid(rawId)) {
    try {
      await supabase.from('trips').delete().eq('id', rawId).eq('user_id', userId)
    } catch {}
  }

  try {
    window.dispatchEvent(new Event('travelmate_trips_updated'))
  } catch {}
}

export async function getProfileStats(userId: string): Promise<ProfileStats> {
  const deletedKeys = loadDeletedTripKeys(userId)
  let remoteTrips: any[] = []
  if (isSupabaseConfigured() && isUuid(userId)) {
    try {
      const { data: trips } = await supabase.from('trips').select('*').eq('user_id', userId)
      if (Array.isArray(trips)) {
        remoteTrips = trips
          .map((t) => normalizeTrip(t, 'Ongoing'))
          .filter((t) => !getTripMatchTokens(t).some((tok) => deletedKeys.has(tok)))
      }
    } catch {}
  }

  const localTrips = loadLocalTrips(userId, deletedKeys)
  const ongoingLocalTokens = new Set<string>()
  localTrips
    .filter((t) => t.status !== 'Completed')
    .forEach((t) => getTripMatchTokens(t).forEach((tok) => ongoingLocalTokens.add(tok)))

  const merged: any[] = []
  const seen = new Set<string>()
  for (const t of [...localTrips, ...remoteTrips]) {
    const tokens = getTripMatchTokens(t)
    if (tokens.length === 0 || tokens.some((tok) => seen.has(tok) || deletedKeys.has(tok))) continue
    if (t.status === 'Completed' && tokens.some((tok) => ongoingLocalTokens.has(tok))) continue
    tokens.forEach((tok) => seen.add(tok))
    merged.push(t)
  }

  const completed = merged.filter((t) => t.status === 'Completed')
  const upcoming = merged.filter((t) => t.status === 'Upcoming' || t.status === 'Planning' || t.status === 'Ongoing')

  // Calculate from trips — no fake data
  const visitedCountries = Array.from(
    new Set(completed.map((t) => String(t.country || '').trim()).filter(Boolean))
  )
  const countries = visitedCountries.length
  const citySet = new Set<string>()
  for (const t of completed) {
    const dest = String(t.destination || '').split(',')[0].trim()
    if (dest) citySet.add(dest.toLowerCase())
    if (Array.isArray(t.stops)) {
      for (const s of t.stops) {
        if (s?.name) citySet.add(String(s.name).trim().toLowerCase())
      }
    }
  }
  const cities = citySet.size
  const totalKm = completed.reduce((sum, t) => sum + (t.total_distance_km || 0), 0)
  const totalDays = completed.reduce((sum, t) => sum + (t.duration_days || 0), 0)

  let mountainTrips = 0
  let templeTrips = 0
  for (const t of completed) {
    const blob = [
      t.title,
      t.destination,
      t.stateOrRegion,
      t.description,
      t.elevation,
      Array.isArray(t.tags) ? t.tags.join(' ') : '',
      Array.isArray(t.stops) ? t.stops.map((s: any) => s?.name).join(' ') : '',
    ]
      .filter(Boolean)
      .join(' ')

    if (MOUNTAIN_RE.test(blob)) mountainTrips += 1
    const templeStops = Array.isArray(t.stops)
      ? t.stops.filter((s: any) => TEMPLE_RE.test(String(s?.name || ''))).length
      : 0
    if (templeStops > 0) templeTrips += templeStops
    else if (TEMPLE_RE.test(blob)) templeTrips += 1
  }

  return {
    totalTrips: merged.length,
    completed: completed.length,
    upcoming: upcoming.length,
    countries,
    visitedCountries,
    cities,
    totalKm,
    totalDays,
    mountainTrips,
    templeTrips,
    trips: merged,
  }
}

export async function checkAndUnlockBadges(userId: string, stats: ProfileStats): Promise<BadgeRecord[]> {
  let allBadges: BadgeRecord[] = SEED_BADGES
  const earnedIds = new Set<string>()
  const badgesKey = getBadgesStorageKey(userId)
  const earnedCodesLocal: Record<string, string> = (() => {
    try {
      const raw = localStorage.getItem(badgesKey)
      const parsed = raw ? JSON.parse(raw) : {}
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  })()

  if (isSupabaseConfigured()) {
    try {
      const { data: remoteBadges } = await supabase.from('badges').select('*')
      if (Array.isArray(remoteBadges) && remoteBadges.length > 0) {
        allBadges = remoteBadges as BadgeRecord[]
      }
      if (isUuid(userId)) {
        const { data: earned } = await supabase.from('user_badges').select('badge_id').eq('user_id', userId)
        earned?.forEach((e: any) => earnedIds.add(e.badge_id))
      }
    } catch {}
  }

  const toUnlock = allBadges.filter((b) => {
    if (earnedIds.has(b.id) || earnedCodesLocal[b.code]) return false
    if (b.threshold_type === 'trips_completed') return stats.completed >= b.threshold_value
    if (b.threshold_type === 'total_km') return stats.totalKm >= b.threshold_value
    if (b.threshold_type === 'countries') return stats.countries >= b.threshold_value
    if (b.threshold_type === 'cities') return stats.cities >= b.threshold_value
    if (b.threshold_type === 'mountain_trips') return stats.mountainTrips >= b.threshold_value
    if (b.threshold_type === 'temple_trips') return stats.templeTrips >= b.threshold_value
    return false
  })

  if (toUnlock.length > 0) {
    const nowIso = new Date().toISOString()
    for (const b of toUnlock) {
      earnedCodesLocal[b.code] = nowIso
      if (isSupabaseConfigured() && isUuid(userId) && !b.id.startsWith('seed-')) {
        try {
          await supabase.from('user_badges').insert({ user_id: userId, badge_id: b.id })
        } catch {}
      }
    }
    try {
      localStorage.setItem(badgesKey, JSON.stringify(earnedCodesLocal))
    } catch {}
  }

  return toUnlock // show celebration popup if any
}

export function groupTripsByYear(trips: any[]): Array<[string, any[]]> {
  const grouped: Record<string, any[]> = {}
  const getTime = (t: any) => {
    const ms = new Date(t.start_date || t.startDate || t.completedAt || t.created_at || t.savedAt || Date.now()).getTime()
    return Number.isFinite(ms) ? ms : 0
  }
  trips.forEach((t) => {
    const dt = new Date(t.start_date || t.startDate || t.completedAt || t.created_at || t.savedAt || Date.now())
    const yr = dt.getFullYear()
    const year = Number.isFinite(yr) ? yr.toString() : String(new Date().getFullYear())
    if (!grouped[year]) grouped[year] = []
    grouped[year].push(t)
  })
  return Object.entries(grouped)
    .sort((a, b) => Number(b[0]) - Number(a[0]))
    .map(([year, list]) => [year, [...list].sort((a, b) => getTime(b) - getTime(a))])
}
