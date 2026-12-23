import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'
import { DOMESTIC_TRIPS, INTERNATIONAL_TRIPS, findTripRegistryMeta } from '../data/tripRegistry'
import { inferCountryFromTrip } from './countries'
import { resolveTripCoverImage } from './destinationCovers'
import { BLUEPRINT_LIMITS, auth, db } from './firebase'
import { getAccurateTripDistanceKm, lookupPlaceCoords } from './geoDistance'
import { ensureUserFirestoreDocs, isFirebaseAccountEligibleForFirestore } from './userSync'
import { autoAddTripToJournal, syncAllCompletedTripsToJournals } from '../utils/journalAutoDirector'

export const ONGOING_TRIPS_KEY = 'travelmate_ongoing_trips'
export const COMPLETED_TRIPS_KEY = 'travelmate_completed_trips'
export const LEGACY_TRIPS_KEY = 'travelmate_trips'
export const POLAR_TRIPS_KEY = 'polar_trips'
export const USER_TRIPS_LEGACY_KEY = 'travelmate_user_trips'
export const DELETED_TRIPS_KEY = 'travelmate_deleted_trips_v1'
export const RECENT_GLOBE_HIGHLIGHT_KEY = 'travelmate_recent_globe_highlight_v1'

export interface RecentGlobeHighlight {
  tripId: string
  completedAt: number
}

function getRecentHighlightKey(explicitUid?: string): string {
  const activeUid = getActiveStorageUid(explicitUid)
  return activeUid !== 'guest' ? `${RECENT_GLOBE_HIGHLIGHT_KEY}_${activeUid}` : RECENT_GLOBE_HIGHLIGHT_KEY
}

export function setRecentGlobeHighlightTrip(tripId: string, explicitUid?: string): void {
  const cleanId = String(tripId || '').trim()
  if (!cleanId) return
  try {
    const payload: RecentGlobeHighlight = { tripId: cleanId, completedAt: Date.now() }
    localStorage.setItem(getRecentHighlightKey(explicitUid), JSON.stringify(payload))
  } catch {}
}

export function getRecentGlobeHighlightTrip(explicitUid?: string): RecentGlobeHighlight | null {
  try {
    const raw = localStorage.getItem(getRecentHighlightKey(explicitUid))
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.tripId) return null
    // Keep showcase flag valid for 10 minutes
    if (Date.now() - Number(parsed.completedAt || 0) > 10 * 60 * 1000) {
      localStorage.removeItem(getRecentHighlightKey(explicitUid))
      return null
    }
    return {
      tripId: String(parsed.tripId),
      completedAt: Number(parsed.completedAt || Date.now()),
    }
  } catch {
    return null
  }
}

export function clearRecentGlobeHighlightTrip(explicitUid?: string): void {
  try {
    localStorage.removeItem(getRecentHighlightKey(explicitUid))
  } catch {}
}

function isValidCoordPair(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat)
  const nLng = Number(lng)
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    Math.abs(nLat) <= 90 &&
    Math.abs(nLng) <= 180 &&
    (Math.abs(nLat) > 0.01 || Math.abs(nLng) > 0.01)
  )
}

export function resolveTripCoordinatesSync(trip: any): { lat: number; lng: number } | null {
  if (!trip) return null
  if (isValidCoordPair(trip?.coordinates?.lat, trip?.coordinates?.lng)) {
    return { lat: Number(trip.coordinates.lat), lng: Number(trip.coordinates.lng) }
  }
  if (isValidCoordPair(trip?.lat, trip?.lng)) {
    return { lat: Number(trip.lat), lng: Number(trip.lng) }
  }

  const idMeta = trip?.id ? findTripRegistryMeta(String(trip.id)) : null
  if (idMeta && isValidCoordPair(idMeta.coordinates?.lat, idMeta.coordinates?.lng)) {
    return { lat: idMeta.coordinates.lat, lng: idMeta.coordinates.lng }
  }

  const rawStops: any[] = []
  if (Array.isArray(trip?.stops)) rawStops.push(...trip.stops)
  if (Array.isArray(trip?.days)) {
    trip.days.forEach((d: any) => {
      if (Array.isArray(d?.stops)) rawStops.push(...d.stops)
    })
  }
  if (Array.isArray(trip?.itinerary)) {
    trip.itinerary.forEach((d: any) => {
      if (Array.isArray(d?.stops)) rawStops.push(...d.stops)
    })
  }

  const originLower = String(trip?.origin || trip?.fromCity || '').toLowerCase().trim()
  const validStops = rawStops.filter((s) => isValidCoordPair(s?.lat, s?.lng))
  if (validStops.length > 0) {
    const nonOrigin = originLower
      ? validStops.filter((s) => {
          const sName = String(s?.name || '').toLowerCase().trim()
          return sName && sName !== originLower && !originLower.includes(sName)
        })
      : validStops
    const pick = nonOrigin[nonOrigin.length - 1] || validStops[validStops.length - 1]
    if (pick) return { lat: Number(pick.lat), lng: Number(pick.lng) }
  }

  const candidates: string[] = []
  if (Array.isArray(trip?.destinations)) {
    trip.destinations.forEach((d: any) => {
      const s = String(d || '').trim()
      if (s && s.toLowerCase() !== originLower) candidates.push(s)
    })
  }
  const destStr = String(trip?.destination || trip?.name || '').trim()
  if (destStr) {
    destStr
      .split(/→|->|\s+to\s+/i)
      .map((s) => s.replace(/\s+(?:and\s+back|round\s*trip|return)\b.*$/i, '').split('•')[0].trim())
      .filter((s) => s && s.toLowerCase() !== originLower && !/^(?:back|home|return)$/i.test(s))
      .reverse()
      .forEach((s) => candidates.push(s))
    candidates.push(destStr)
  }
  if (trip?.stateOrRegion) candidates.push(String(trip.stateOrRegion))
  if (trip?.title) candidates.push(String(trip.title))

  for (const cand of candidates) {
    const found = lookupPlaceCoords(cand)
    if (found && isValidCoordPair(found.lat, found.lng)) {
      return { lat: found.lat, lng: found.lng }
    }
    const meta = findTripRegistryMeta(cand)
    if (meta && isValidCoordPair(meta.coordinates?.lat, meta.coordinates?.lng)) {
      return { lat: meta.coordinates.lat, lng: meta.coordinates.lng }
    }
  }

  return null
}

export function isCompletedTripStatus(status: unknown): boolean {
  return String(status || '').trim().toLowerCase() === 'completed'
}

export function isExplicitNonCompletedStatus(status: unknown): boolean {
  const lower = String(status || '').trim().toLowerCase()
  return (
    lower === 'ongoing' ||
    lower === 'planning' ||
    lower === 'planned' ||
    lower === 'upcoming' ||
    lower === 'active' ||
    lower === 'started' ||
    lower === 'in_progress' ||
    lower === 'in progress' ||
    lower === 'draft'
  )
}

export function getTripDedupeKey(t: any): string {
  return String(t?.id || `${t?.title || ''}_${t?.destination || ''}`)
    .toLowerCase()
    .trim()
}

export function getTripMatchTokens(t: any): string[] {
  const tokens: string[] = []
  const addTok = (val: unknown) => {
    const clean = String(val || '').toLowerCase().trim()
    if (clean && !tokens.includes(clean)) tokens.push(clean)
  }
  addTok(getTripDedupeKey(t))
  if (t?.id !== undefined) addTok(t.id)
  const title = String(t?.title || '').trim().toLowerCase()
  const dest = String(t?.destination || t?.name || '').trim().toLowerCase()
  if (title && dest) {
    addTok(`${title}_${dest}`)
    addTok(`${title}::${dest}`)
  }
  return tokens
}

function matchesAnyToken(t: any, tokenSet: Set<string>): boolean {
  return getTripMatchTokens(t).some((tok) => tokenSet.has(tok))
}

function getActiveStorageUid(explicitUid?: string): string {
  return (explicitUid && explicitUid !== 'guest' ? explicitUid : auth.currentUser?.uid) || 'guest'
}

export function getDeletedTripsStorageKey(explicitUid?: string): string {
  const activeUid = getActiveStorageUid(explicitUid)
  return activeUid !== 'guest' ? `${DELETED_TRIPS_KEY}_${activeUid}` : DELETED_TRIPS_KEY
}

export function loadDeletedTripKeysSet(explicitUid?: string): Set<string> {
  try {
    const raw = localStorage.getItem(getDeletedTripsStorageKey(explicitUid))
    const arr = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(arr) ? arr.map((x) => String(x).toLowerCase().trim()) : [])
  } catch {
    return new Set()
  }
}

function readJsonArray(key: string): any[] {
  try {
    const raw = localStorage.getItem(key)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeJsonArray(key: string, items: any[]) {
  try {
    localStorage.setItem(key, JSON.stringify(items))
  } catch {}
}

function sanitizeMismatchedTripBuckets(explicitUid?: string): void {
  const deleted = loadDeletedTripKeysSet(explicitUid)
  const ongoingRaw = readJsonArray(ONGOING_TRIPS_KEY)
  const completedRaw = readJsonArray(COMPLETED_TRIPS_KEY)

  // Collect all tokens for trips that are actively ongoing/planned for the current user
  const activeOngoingTokens = new Set<string>()
  for (const bucket of [ongoingRaw, readJsonArray(LEGACY_TRIPS_KEY), readJsonArray(POLAR_TRIPS_KEY)]) {
    for (const item of bucket) {
      if (!item || !belongsToActiveUser(item, explicitUid)) continue
      if (!isCompletedTripStatus(item?.status)) {
        getTripMatchTokens(item).forEach((tok) => activeOngoingTokens.add(tok))
      }
    }
  }

  const validCompleted: any[] = []
  const leakedToOngoing: any[] = []
  let completedChanged = false

  for (const item of completedRaw) {
    if (!item) {
      completedChanged = true
      continue
    }
    if (!belongsToActiveUser(item, explicitUid)) {
      validCompleted.push(item)
      continue
    }
    if (matchesAnyToken(item, deleted)) {
      completedChanged = true
      continue
    }
    const explicitlyCompleted = isCompletedTripStatus(item?.status)
    const conflictsWithOngoing = matchesAnyToken(item, activeOngoingTokens)
    if (!explicitlyCompleted || conflictsWithOngoing) {
      if (!explicitlyCompleted) {
        leakedToOngoing.push(item)
      }
      completedChanged = true
    } else {
      validCompleted.push(item)
    }
  }

  if (completedChanged) {
    writeJsonArray(COMPLETED_TRIPS_KEY, validCompleted)
  }

  // Also ensure ONGOING_TRIPS_KEY never keeps already-completed or deleted items for current user
  const cleanedOngoing: any[] = []
  const ongoingTokens = new Set<string>()
  let ongoingChanged = false

  for (const item of ongoingRaw) {
    if (!item) {
      ongoingChanged = true
      continue
    }
    if (!belongsToActiveUser(item, explicitUid)) {
      cleanedOngoing.push(item)
      continue
    }
    if (matchesAnyToken(item, deleted) || isCompletedTripStatus(item?.status)) {
      ongoingChanged = true
      continue
    }
    cleanedOngoing.push(item)
    getTripMatchTokens(item).forEach((tok) => ongoingTokens.add(tok))
  }

  for (const item of leakedToOngoing) {
    if (!matchesAnyToken(item, ongoingTokens) && !matchesAnyToken(item, deleted)) {
      cleanedOngoing.unshift(normalizeTripEntry(item, 'Ongoing'))
      getTripMatchTokens(item).forEach((tok) => ongoingTokens.add(tok))
      ongoingChanged = true
    }
  }

  if (ongoingChanged) {
    writeJsonArray(ONGOING_TRIPS_KEY, cleanedOngoing)
  }
}

function normalizeTripEntry(t: any, fallbackStatus: 'Ongoing' | 'Completed') {
  const cover = resolveTripCoverImage(t)
  const km = getAccurateTripDistanceKm(t)
  const country = inferCountryFromTrip(t)
  const rawStatus = String(t?.status || fallbackStatus).trim()
  const lower = rawStatus.toLowerCase()
  const status =
    lower === 'completed'
      ? 'Completed'
      : lower === 'planning' || lower === 'planned'
        ? 'Planning'
        : lower === 'upcoming'
          ? 'Upcoming'
          : 'Ongoing'

  const ensuredId =
    String(t?.id ?? '').trim() ||
    String(`${t?.title || ''}_${t?.destination || ''}_${t?.createdAt || ''}`)
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/(^-|-$)/g, '') ||
    'trip-entry'

  const resolvedCoords = resolveTripCoordinatesSync(t)

  return {
    ...t,
    id: ensuredId,
    status,
    country: t?.country || country,
    destination: String(t?.destination || t?.name || t?.title || 'Trip').trim(),
    coverImage: t?.coverImage || cover,
    cover_url: t?.cover_url || cover,
    image: t?.image || cover,
    totalDistanceKm: t?.totalDistanceKm ?? km,
    total_distance_km: t?.total_distance_km ?? km,
    ...(resolvedCoords ? { coordinates: resolvedCoords } : {}),
  }
}

export function belongsToActiveUser(t: any, explicitUid?: string): boolean {
  const activeUid = getActiveStorageUid(explicitUid)
  const owner = t?.ownerId ? String(t.ownerId).trim() : ''
  if (activeUid !== 'guest') {
    return owner === activeUid
  }
  return !owner || owner === 'guest'
}

function collectOngoingActiveTokens(explicitUid?: string): Set<string> {
  const tokens = new Set<string>()
  for (const key of [ONGOING_TRIPS_KEY, LEGACY_TRIPS_KEY, POLAR_TRIPS_KEY]) {
    readJsonArray(key)
      .filter((t) => belongsToActiveUser(t, explicitUid))
      .forEach((t) => {
        if (!isCompletedTripStatus(t?.status)) {
          getTripMatchTokens(t).forEach((tok) => tokens.add(tok))
        }
      })
  }
  return tokens
}

function collectVerifiedCompletedTokens(explicitUid?: string): Set<string> {
  const deleted = loadDeletedTripKeysSet(explicitUid)
  const ongoingActiveTokens = collectOngoingActiveTokens(explicitUid)

  const completedTokens = new Set<string>()
  for (const key of [COMPLETED_TRIPS_KEY, LEGACY_TRIPS_KEY, POLAR_TRIPS_KEY]) {
    readJsonArray(key)
      .filter((t) => belongsToActiveUser(t, explicitUid))
      .forEach((t) => {
        if (!isCompletedTripStatus(t?.status)) return
        if (matchesAnyToken(t, deleted) || matchesAnyToken(t, ongoingActiveTokens)) return
        getTripMatchTokens(t).forEach((tok) => completedTokens.add(tok))
      })
  }

  return completedTokens
}

export function loadUnifiedOngoingTrips(explicitUid?: string): any[] {
  sanitizeMismatchedTripBuckets(explicitUid)
  const deleted = loadDeletedTripKeysSet(explicitUid)
  const completedTokens = collectVerifiedCompletedTokens(explicitUid)

  const seen = new Set<string>()
  const result: any[] = []

  const pushIfOngoing = (t: any) => {
    if (!t || !belongsToActiveUser(t, explicitUid)) return
    const key = getTripDedupeKey(t)
    if (!key || seen.has(key) || matchesAnyToken(t, deleted) || matchesAnyToken(t, completedTokens)) return
    if (isCompletedTripStatus(t?.status)) return
    seen.add(key)
    getTripMatchTokens(t).forEach((tok) => seen.add(tok))
    result.push(normalizeTripEntry(t, 'Ongoing'))
  }

  readJsonArray(ONGOING_TRIPS_KEY).forEach(pushIfOngoing)
  readJsonArray(LEGACY_TRIPS_KEY).forEach(pushIfOngoing)
  readJsonArray(POLAR_TRIPS_KEY).forEach(pushIfOngoing)

  return result
}

export function loadUnifiedUserCompletedTrips(explicitUid?: string): any[] {
  sanitizeMismatchedTripBuckets(explicitUid)
  const deleted = loadDeletedTripKeysSet(explicitUid)
  const ongoingActiveTokens = collectOngoingActiveTokens(explicitUid)

  const seen = new Set<string>()
  const result: any[] = []

  const pushIfCompleted = (t: any) => {
    if (!t || !belongsToActiveUser(t, explicitUid)) return
    const key = getTripDedupeKey(t)
    if (!key || seen.has(key) || matchesAnyToken(t, deleted) || matchesAnyToken(t, ongoingActiveTokens)) return
    if (!isCompletedTripStatus(t?.status)) return
    seen.add(key)
    getTripMatchTokens(t).forEach((tok) => seen.add(tok))
    result.push(normalizeTripEntry({ ...t, status: 'Completed' }, 'Completed'))
  }

  readJsonArray(COMPLETED_TRIPS_KEY).forEach(pushIfCompleted)
  readJsonArray(LEGACY_TRIPS_KEY).forEach(pushIfCompleted)
  readJsonArray(POLAR_TRIPS_KEY).forEach(pushIfCompleted)

  return result
}

export function loadUnifiedFeaturedCompletedTrips(explicitUid?: string): any[] {
  const deleted = loadDeletedTripKeysSet(explicitUid)
  const userCompletedKeys = new Set(
    loadUnifiedUserCompletedTrips(explicitUid).map((t) => getTripDedupeKey(t))
  )
  const ongoingKeys = new Set(
    loadUnifiedOngoingTrips(explicitUid).map((t) => getTripDedupeKey(t))
  )
  return [...DOMESTIC_TRIPS, ...INTERNATIONAL_TRIPS]
    .filter((t) => {
      const key = getTripDedupeKey(t)
      return key && !deleted.has(key) && !userCompletedKeys.has(key) && !ongoingKeys.has(key)
    })
    .map((t) => ({ ...t, status: 'Completed' as const }))
}

export function loadAllCompletedTripsCount(explicitUid?: string): number {
  return loadUnifiedUserCompletedTrips(explicitUid).length + loadUnifiedFeaturedCompletedTrips(explicitUid).length
}

export function buildSafeFirestoreTripPayload(uid: string, normalized: any) {
  const rawCover = String(normalized?.coverImage || normalized?.coverUrl || '').trim()
  const coverUrl =
    rawCover && !rawCover.startsWith('data:') && rawCover.length <= BLUEPRINT_LIMITS.urlMax
      ? rawCover
      : ''
  const rawTitle = String(normalized?.title || normalized?.destination || 'Trip').trim()
  const rawDest = String(normalized?.destination || normalized?.title || 'Destination').trim()
  const rawCountry = String(normalized?.country || 'India').trim()
  const daysNum = Number(normalized?.daysCount || normalized?.duration_days || normalized?.itinerary?.length || 1)
  const distNum = Number(normalized?.totalDistanceKm || normalized?.total_distance_km || 0)
  const budgetNum = Number(normalized?.totalBudgetInr || normalized?.totalBudget || normalized?.totalCost || 0)
  const sourceTripId = String(normalized?.sourceTripId || '').trim().slice(0, BLUEPRINT_LIMITS.idMax)
  const sharedFromUid = String(normalized?.sharedFromUid || '').trim().slice(0, BLUEPRINT_LIMITS.idMax)
  const sharedFromName = String(normalized?.sharedFromName || '').trim().slice(0, BLUEPRINT_LIMITS.fullNameMax)

  return {
    id: String(normalized.id),
    ownerId: uid,
    title: (rawTitle || 'Trip').slice(0, BLUEPRINT_LIMITS.tripTitleMax),
    destination: (rawDest || 'Destination').slice(0, BLUEPRINT_LIMITS.destinationMax),
    country: (rawCountry || 'India').slice(0, BLUEPRINT_LIMITS.countryMax),
    status: isCompletedTripStatus(normalized?.status)
      ? 'Completed'
      : normalized?.status === 'Planning' || normalized?.status === 'Upcoming'
        ? normalized.status
        : 'Ongoing',
    totalDistanceKm: Math.min(100000, Math.max(0, Math.round(Number.isFinite(distNum) ? distNum : 0))),
    durationDays: Math.min(365, Math.max(0, Math.round(Number.isFinite(daysNum) ? daysNum : 1))),
    totalBudgetInr: Math.min(100000000, Math.max(0, Math.round(Number.isFinite(budgetNum) ? budgetNum : 0))),
    coverUrl,
    routeSummary: String(normalized?.routeSummary || normalized?.route || rawDest).slice(0, 200),
    origin: String(normalized?.origin || '').slice(0, 120),
    mode: String(normalized?.mode || 'TravelMate').slice(0, 40),
    flag: String(normalized?.flag || '🇮🇳').slice(0, 16),
    ...(sourceTripId ? { sourceTripId } : {}),
    ...(sharedFromUid ? { sharedFromUid } : {}),
    ...(sharedFromName ? { sharedFromName } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
}

export function addOngoingTripInStorage(newTrip: any): any[] {
  const activeUid = getActiveStorageUid(newTrip?.ownerId)
  const incomingStatus = isCompletedTripStatus(newTrip?.status) ? 'Ongoing' : newTrip?.status || 'Ongoing'
  const normalized = normalizeTripEntry(
    {
      ...newTrip,
      ownerId: newTrip?.ownerId || activeUid,
      status: incomingStatus,
    },
    'Ongoing'
  )
  const key = getTripDedupeKey(normalized)
  const targetTokens = new Set(getTripMatchTokens(normalized))

  // Ensure it isn't blocked in deleted list for active user
  try {
    const delKey = getDeletedTripsStorageKey(activeUid)
    const deleted = readJsonArray(delKey).filter(
      (k) => !targetTokens.has(String(k).toLowerCase().trim())
    )
    writeJsonArray(delKey, deleted)
  } catch {}

  const notTargetForOwner = (t: any) =>
    !belongsToActiveUser(t, activeUid) || (getTripDedupeKey(t) !== key && !matchesAnyToken(t, targetTokens))

  const currentCompleted = readJsonArray(COMPLETED_TRIPS_KEY).filter(notTargetForOwner)
  writeJsonArray(COMPLETED_TRIPS_KEY, currentCompleted)

  const currentOngoing = readJsonArray(ONGOING_TRIPS_KEY).filter(notTargetForOwner)
  writeJsonArray(ONGOING_TRIPS_KEY, [normalized, ...currentOngoing])

  const currentLegacy = readJsonArray(LEGACY_TRIPS_KEY).filter(notTargetForOwner)
  writeJsonArray(LEGACY_TRIPS_KEY, [normalized, ...currentLegacy])

  const currentPolar = readJsonArray(POLAR_TRIPS_KEY).filter(notTargetForOwner)
  writeJsonArray(POLAR_TRIPS_KEY, [normalized, ...currentPolar])

  const fbUser = auth.currentUser
  const exactDocId = String(normalized?.id || '').trim()
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(fbUser.uid) &&
    BLUEPRINT_LIMITS.idPattern.test(exactDocId) &&
    (!normalized?.ownerId || String(normalized.ownerId).trim() === fbUser.uid)
  ) {
    void ensureUserFirestoreDocs(fbUser)
      .then(() =>
        setDoc(
          doc(db, 'users', fbUser.uid, 'trips', exactDocId),
          buildSafeFirestoreTripPayload(fbUser.uid, normalized)
        )
      )
      .catch(() => {})
  }

  window.dispatchEvent(new Event('travelmate_trips_updated'))
  return loadUnifiedOngoingTrips(activeUid)
}

export function addAcceptedTripToStorage(tripPayload: any, ownerUid?: string): any {
  const effectiveOwner = getActiveStorageUid(ownerUid || tripPayload?.ownerId)
  const isCompleted = isCompletedTripStatus(tripPayload?.status)
  const normalized = normalizeTripEntry(
    {
      ...tripPayload,
      ownerId: effectiveOwner,
      status: isCompleted ? 'Completed' : tripPayload?.status || 'Ongoing',
    },
    isCompleted ? 'Completed' : 'Ongoing'
  )
  const key = getTripDedupeKey(normalized)
  const targetTokens = new Set(getTripMatchTokens(normalized))

  // Ensure it isn't blocked in deleted list for target owner
  try {
    const delKey = getDeletedTripsStorageKey(effectiveOwner)
    const deleted = readJsonArray(delKey).filter(
      (k) => !targetTokens.has(String(k).toLowerCase().trim())
    )
    writeJsonArray(delKey, deleted)
  } catch {}

  const notTargetForOwner = (t: any) =>
    !belongsToActiveUser(t, effectiveOwner) ||
    (getTripDedupeKey(t) !== key && !matchesAnyToken(t, targetTokens))

  if (isCompleted) {
    const currentCompleted = readJsonArray(COMPLETED_TRIPS_KEY).filter(notTargetForOwner)
    writeJsonArray(COMPLETED_TRIPS_KEY, [normalized, ...currentCompleted])
    const currentOngoing = readJsonArray(ONGOING_TRIPS_KEY).filter(notTargetForOwner)
    writeJsonArray(ONGOING_TRIPS_KEY, currentOngoing)
  } else {
    const currentCompleted = readJsonArray(COMPLETED_TRIPS_KEY).filter(notTargetForOwner)
    writeJsonArray(COMPLETED_TRIPS_KEY, currentCompleted)
    const currentOngoing = readJsonArray(ONGOING_TRIPS_KEY).filter(notTargetForOwner)
    writeJsonArray(ONGOING_TRIPS_KEY, [normalized, ...currentOngoing])
  }

  const currentLegacy = readJsonArray(LEGACY_TRIPS_KEY).filter(notTargetForOwner)
  writeJsonArray(LEGACY_TRIPS_KEY, [normalized, ...currentLegacy])

  if (isCompleted) {
    autoAddTripToJournal(normalized, { preloadAudio: true })
  }

  window.dispatchEvent(new Event('travelmate_trips_updated'))
  return normalized
}

export async function syncFirestoreUserTripsIntoStorage(uid: string): Promise<void> {
  const fbUser = auth.currentUser
  if (
    !fbUser ||
    !isFirebaseAccountEligibleForFirestore(fbUser) ||
    fbUser.uid !== uid ||
    !BLUEPRINT_LIMITS.idPattern.test(uid)
  ) {
    return
  }
  try {
    const q = query(
      collection(db, 'users', uid, 'trips'),
      where('ownerId', '==', uid),
      limit(50)
    )
    const snap = await getDocs(q)
    if (snap.empty) return

    const deleted = loadDeletedTripKeysSet(uid)
    let changed = false
    let ongoingList = readJsonArray(ONGOING_TRIPS_KEY)
    let completedList = readJsonArray(COMPLETED_TRIPS_KEY)
    let legacyList = readJsonArray(LEGACY_TRIPS_KEY)
    let polarList = readJsonArray(POLAR_TRIPS_KEY)

    const syncedCompletedTrips: any[] = []

    for (const d of snap.docs) {
      const data = d.data()
      const key = String(data.id || d.id).toLowerCase().trim()
      if (!key || deleted.has(key)) continue

      const sourceTripId = data.sourceTripId ? String(data.sourceTripId).trim() : ''
      let sharedData: Record<string, any> | null = null
      const lookupSharedId = sourceTripId || (data.sharedFromUid ? '' : String(data.id || d.id))
      if (lookupSharedId && BLUEPRINT_LIMITS.idPattern.test(lookupSharedId)) {
        try {
          const sharedSnap = await getDoc(doc(db, 'sharedTrips', lookupSharedId))
          if (sharedSnap.exists()) {
            sharedData = sharedSnap.data()
          }
        } catch {
          // Non-shared trip or offline — proceed with user trip doc
        }
      }

      let parsedItinerary: any[] = []
      if (typeof sharedData?.itineraryJson === 'string' && sharedData.itineraryJson.trim()) {
        try {
          const parsed = JSON.parse(sharedData.itineraryJson)
          if (Array.isArray(parsed)) parsedItinerary = parsed
        } catch {}
      }
      let parsedProgress: { completedDays?: number[]; completedHours?: string[] } = {}
      if (typeof sharedData?.progressJson === 'string' && sharedData.progressJson.trim()) {
        try {
          const parsed = JSON.parse(sharedData.progressJson)
          if (parsed && typeof parsed === 'object') parsedProgress = parsed
        } catch {}
      }

      const daysCount = Number(sharedData?.durationDays || data.durationDays || parsedItinerary.length || 1)
      const isCompleted = isCompletedTripStatus(sharedData?.status || data.status)
      const fallbackItinerary = Array.from({ length: Math.max(1, Math.min(30, daysCount)) }, (_, i) => ({
        day: i + 1,
        title: `Day ${i + 1} • ${String(data.destination || 'Explore')}`,
        route: String(data.routeSummary || data.destination || ''),
        distanceKm: Math.round(Number(data.totalDistanceKm || 0) / Math.max(1, daysCount)),
        cost: Math.round(Number(data.totalBudgetInr || 25000) / Math.max(1, daysCount)),
        activities: [],
      }))

      const hydrated = normalizeTripEntry(
        {
          id: String(data.id || d.id),
          ownerId: uid,
          title: String(sharedData?.title || data.title || data.destination || 'Shared Trip'),
          destination: String(sharedData?.destination || data.destination || data.title || 'Destination'),
          country: String(sharedData?.country || data.country || 'India'),
          status: isCompleted ? 'Completed' : String(sharedData?.status || data.status || 'Ongoing'),
          totalDistanceKm: Number(sharedData?.totalDistanceKm ?? data.totalDistanceKm ?? 0),
          daysCount,
          totalBudget: Number(sharedData?.totalBudgetInr ?? data.totalBudgetInr ?? 25000),
          totalCost: Number(sharedData?.totalBudgetInr ?? data.totalBudgetInr ?? 25000),
          coverImage: sharedData?.coverUrl
            ? String(sharedData.coverUrl)
            : data.coverUrl
              ? String(data.coverUrl)
              : undefined,
          routeSummary: sharedData?.routeSummary
            ? String(sharedData.routeSummary)
            : data.routeSummary
              ? String(data.routeSummary)
              : undefined,
          origin: sharedData?.origin
            ? String(sharedData.origin)
            : data.origin
              ? String(data.origin)
              : undefined,
          mode: sharedData?.mode
            ? String(sharedData.mode)
            : data.mode
              ? String(data.mode)
              : undefined,
          flag: sharedData?.flag
            ? String(sharedData.flag)
            : data.flag
              ? String(data.flag)
              : undefined,
          startDate: sharedData?.startDate ? String(sharedData.startDate) : undefined,
          endDate: sharedData?.endDate ? String(sharedData.endDate) : undefined,
          ...(sourceTripId ? { sourceTripId } : sharedData ? { sourceTripId: String(sharedData.id || lookupSharedId) } : {}),
          sharedFromUid: data.sharedFromUid ? String(data.sharedFromUid) : undefined,
          sharedFromName: data.sharedFromName ? String(data.sharedFromName) : undefined,
          ...(Array.isArray(parsedProgress.completedDays) ? { completedDays: parsedProgress.completedDays } : {}),
          ...(Array.isArray(parsedProgress.completedHours) ? { completedHours: parsedProgress.completedHours } : {}),
          itinerary: parsedItinerary.length > 0 ? parsedItinerary : fallbackItinerary,
        },
        isCompleted ? 'Completed' : 'Ongoing'
      )
      const targetTokens = new Set(getTripMatchTokens(hydrated))
      if (matchesAnyToken(hydrated, deleted)) continue

      if (isCompleted) {
        syncedCompletedTrips.push(hydrated)
        const nextOngoing = ongoingList.filter(
          (t) => !(belongsToActiveUser(t, uid) && matchesAnyToken(t, targetTokens))
        )
        if (nextOngoing.length !== ongoingList.length) {
          ongoingList = nextOngoing
          changed = true
        }
        if (!completedList.some((t) => belongsToActiveUser(t, uid) && matchesAnyToken(t, targetTokens))) {
          completedList.unshift(hydrated)
          changed = true
        }
      } else {
        const nextCompleted = completedList.filter(
          (t) => !(belongsToActiveUser(t, uid) && matchesAnyToken(t, targetTokens))
        )
        if (nextCompleted.length !== completedList.length) {
          completedList = nextCompleted
          changed = true
        }
        if (!ongoingList.some((t) => belongsToActiveUser(t, uid) && matchesAnyToken(t, targetTokens))) {
          ongoingList.unshift(hydrated)
          changed = true
        }
        const fixExtra = (list: any[]) => {
          let localModified = false
          const next = list.map((t) => {
            if (belongsToActiveUser(t, uid) && matchesAnyToken(t, targetTokens) && isCompletedTripStatus(t?.status)) {
              localModified = true
              return { ...t, status: hydrated.status }
            }
            return t
          })
          return { next, localModified }
        }
        const leg = fixExtra(legacyList)
        if (leg.localModified) {
          legacyList = leg.next
          changed = true
        }
        const pol = fixExtra(polarList)
        if (pol.localModified) {
          polarList = pol.next
          changed = true
        }
      }

      // Enrich existing local entries with sourceTripId / full shared itinerary if missing
      if (sharedData || sourceTripId) {
        const enrichList = (list: any[]) => {
          let mod = false
          const next = list.map((t) => {
            if (!belongsToActiveUser(t, uid) || !matchesAnyToken(t, targetTokens)) return t
            const needsSource = !t.sourceTripId && hydrated.sourceTripId
            const needsItinerary =
              parsedItinerary.length > 0 &&
              (!Array.isArray(t.itinerary) ||
                t.itinerary.length === 0 ||
                t.itinerary.every((day: any) => !Array.isArray(day?.activities) || day.activities.length <= 1))
            if (!needsSource && !needsItinerary) return t
            mod = true
            return {
              ...t,
              ...(needsSource ? { sourceTripId: hydrated.sourceTripId } : {}),
              ...(needsItinerary ? { itinerary: parsedItinerary } : {}),
              ...(hydrated.startDate && !t.startDate ? { startDate: hydrated.startDate } : {}),
              ...(hydrated.endDate && !t.endDate ? { endDate: hydrated.endDate } : {}),
            }
          })
          return { next, mod }
        }
        const eOngoing = enrichList(ongoingList)
        if (eOngoing.mod) { ongoingList = eOngoing.next; changed = true }
        const eCompleted = enrichList(completedList)
        if (eCompleted.mod) { completedList = eCompleted.next; changed = true }
        const eLegacy = enrichList(legacyList)
        if (eLegacy.mod) { legacyList = eLegacy.next; changed = true }
      }
    }

    if (changed) {
      writeJsonArray(ONGOING_TRIPS_KEY, ongoingList)
      writeJsonArray(COMPLETED_TRIPS_KEY, completedList)
      writeJsonArray(LEGACY_TRIPS_KEY, legacyList)
      writeJsonArray(POLAR_TRIPS_KEY, polarList)
      window.dispatchEvent(new Event('travelmate_trips_updated'))
    }

    if (syncedCompletedTrips.length > 0) {
      syncAllCompletedTripsToJournals(syncedCompletedTrips, { preloadLatestAudio: true })
    }
  } catch {
    // Offline or rule-protected; localStorage remains intact
  }
}

export function updateTripInStorage(updated: any, explicitUid?: string): void {
  const key = getTripDedupeKey(updated)
  if (!key) return
  const targetUid = explicitUid || updated?.ownerId
  const targetTokens = new Set(getTripMatchTokens(updated))

  // If an ongoing trip explicitly transitions status to Completed via update, run full completion + auto-journal pipeline
  if (isCompletedTripStatus(updated?.status)) {
    const existingOngoing = readJsonArray(ONGOING_TRIPS_KEY).find(
      (item) => belongsToActiveUser(item, targetUid) && matchesAnyToken(item, targetTokens)
    )
    if (existingOngoing) {
      completeOngoingTripInStorage({ ...existingOngoing, ...updated })
      return
    }
  }

  let completedMatch: any = null
  for (const storageKey of [ONGOING_TRIPS_KEY, COMPLETED_TRIPS_KEY, LEGACY_TRIPS_KEY, POLAR_TRIPS_KEY]) {
    const list = readJsonArray(storageKey)
    let changed = false
    const next = list.map((item) => {
      if (belongsToActiveUser(item, targetUid) && matchesAnyToken(item, targetTokens)) {
        changed = true
        const merged = { ...item, ...updated }
        if (isCompletedTripStatus(merged?.status)) {
          completedMatch = merged
        }
        return merged
      }
      return item
    })
    if (changed) writeJsonArray(storageKey, next)
  }

  if (completedMatch) {
    autoAddTripToJournal(completedMatch, { preloadAudio: false })
  }

  window.dispatchEvent(new Event('travelmate_trips_updated'))
}

export function completeOngoingTripInStorage(trip: any): {
  completedTrip: any
  ongoingTrips: any[]
  completedTrips: any[]
} {
  const activeUid = getActiveStorageUid(trip?.ownerId)
  const targetTokens = new Set(getTripMatchTokens(trip))

  const daysList = Array.isArray(trip?.itinerary)
    ? trip.itinerary
    : Array.isArray(trip?.days)
      ? trip.days
      : []
  const totalDays =
    typeof trip?.daysCount === 'number' && trip.daysCount > 0
      ? trip.daysCount
      : daysList.length || 1
  const allDayNumbers = Array.from({ length: totalDays }, (_, i) => i + 1)

  const completedTrip = normalizeTripEntry(
    {
      ...trip,
      ownerId: trip?.ownerId || activeUid,
      status: 'Completed',
      completedDays:
        Array.isArray(trip?.completedDays) && trip.completedDays.length >= totalDays
          ? trip.completedDays
          : allDayNumbers,
      completedAt: new Date().toISOString(),
    },
    'Completed'
  )

  const matchesTarget = (item: any) =>
    belongsToActiveUser(item, activeUid) && matchesAnyToken(item, targetTokens)

  const nextOngoingRaw = readJsonArray(ONGOING_TRIPS_KEY).filter((item) => !matchesTarget(item))
  writeJsonArray(ONGOING_TRIPS_KEY, nextOngoingRaw)

  const nextCompletedRaw = [
    completedTrip,
    ...readJsonArray(COMPLETED_TRIPS_KEY).filter((item) => !matchesTarget(item)),
  ]
  writeJsonArray(COMPLETED_TRIPS_KEY, nextCompletedRaw)

  for (const extraKey of [LEGACY_TRIPS_KEY, POLAR_TRIPS_KEY]) {
    const list = readJsonArray(extraKey)
    let found = false
    const updatedList = list.map((item) => {
      if (matchesTarget(item)) {
        found = true
        return completedTrip
      }
      return item
    })
    if (found) writeJsonArray(extraKey, updatedList)
  }

  // Sync completion status to Firestore when the signed-in owner completes a synced trip
  const fbUser = auth.currentUser
  const exactDocId = String(completedTrip?.id || '').trim()
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(fbUser.uid) &&
    BLUEPRINT_LIMITS.idPattern.test(exactDocId) &&
    (!trip?.ownerId || String(trip.ownerId).trim() === fbUser.uid)
  ) {
    void updateDoc(doc(db, 'users', fbUser.uid, 'trips', exactDocId), {
      status: 'Completed',
      updatedAt: serverTimestamp(),
    }).catch(() => {
      void setDoc(
        doc(db, 'users', fbUser.uid, 'trips', exactDocId),
        buildSafeFirestoreTripPayload(fbUser.uid, completedTrip)
      ).catch(() => {})
    })
  }

  // Automatically compile and enroll this completed trip into Digital Travel Journals
  autoAddTripToJournal(completedTrip, { preloadAudio: true })

  // Flag newly completed trip so the 3D globe immediately spotlights its highlight pin
  setRecentGlobeHighlightTrip(String(completedTrip.id), activeUid)

  window.dispatchEvent(
    new CustomEvent('travelmate_trips_updated', {
      detail: { completedTripId: String(completedTrip.id) },
    })
  )

  return {
    completedTrip,
    ongoingTrips: loadUnifiedOngoingTrips(activeUid),
    completedTrips: loadUnifiedUserCompletedTrips(activeUid),
  }
}

export function buildPostDraftFromTrip(trip: any): {
  initialPhotos: string[]
  location: string
  caption: string
  hashtags: string[]
  title: string
} {
  const dest = String(trip?.destination || trip?.name || trip?.title || 'Amazing Journey').trim()
  const country = String(trip?.country || '').trim()
  const location =
    country && !dest.toLowerCase().includes(country.toLowerCase()) ? `${dest}, ${country}` : dest
  const days = Number(trip?.daysCount || trip?.duration_days || trip?.itinerary?.length || 1)
  const km = getAccurateTripDistanceKm(trip)
  const route = String(trip?.routeSummary || trip?.route || '').trim()

  const cover = resolveTripCoverImage(trip)
  const stopPhotos = Array.isArray(trip?.stops)
    ? trip.stops.map((s: any) => s?.image).filter((x: unknown) => typeof x === 'string' && Boolean(x))
    : []
  let savedTripPhotos: string[] = []
  try {
    const raw = localStorage.getItem(`travelmate_trip_photos_${trip?.id || dest}`)
    const parsed = raw ? JSON.parse(raw) : []
    if (Array.isArray(parsed)) {
      savedTripPhotos = parsed.map((p: any) => p?.url).filter((u: unknown) => typeof u === 'string' && Boolean(u))
    }
  } catch {}

  const initialPhotos = Array.from(new Set([cover, ...savedTripPhotos, ...stopPhotos])).slice(0, 6)

  const summaryParts = [
    `Just completed my ${days}-day journey to ${dest}!`,
    route ? `Route: ${route}` : '',
    km > 0 ? `${km.toLocaleString('en-IN')} km covered.` : '',
  ].filter(Boolean)

  const cleanTag = dest.split(',')[0].replace(/[^a-zA-Z0-9]/g, '')
  const hashtags = Array.from(
    new Set(
      [
        cleanTag ? `#${cleanTag}` : '',
        '#TravelMate',
        '#JourneyCompleted',
        country ? `#${country.replace(/[^a-zA-Z0-9]/g, '')}` : '',
      ].filter(Boolean)
    )
  )

  return {
    initialPhotos,
    location,
    caption: summaryParts.join(' '),
    hashtags,
    title: String(trip?.title || `${dest} Memories`).trim(),
  }
}
