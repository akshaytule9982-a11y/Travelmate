import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore'
import {
  BLUEPRINT_LIMITS,
  OperationType,
  auth,
  db,
  handleFirestoreError,
  waitForFirestoreSubscriptionReady,
} from './firebase'
import { loadUserProfile } from './profile'
import { fetchProfileMedia, sanitizeProfileImageForDisplay } from './profileMedia'
import { resolveTripCoverImage } from './destinationCovers'
import { getAccurateTripDistanceKm } from './geoDistance'
import { addAcceptedTripToStorage, buildSafeFirestoreTripPayload } from './tripStorage'
import {
  ensureUserFirestoreDocs,
  hashEmailSha256,
  isFirebaseAccountEligibleForFirestore,
  isOfflineError,
  sanitizeUsername,
  waitForUserSync,
} from './userSync'

export interface TravelerBuddyAccount {
  uid: string
  fullName: string
  username: string
  avatarUrl?: string
  coverUrl?: string
  location?: string
}

export type TripInviteStatus = 'pending' | 'accepted' | 'declined'

export interface TripBuddyInvite {
  id: string
  tripId: string
  tripTitle: string
  tripDestination: string
  tripCountry: string
  tripStatus: 'Planning' | 'Upcoming' | 'Ongoing' | 'Completed'
  routeSummary?: string
  origin?: string
  mode?: string
  flag?: string
  durationDays?: number
  totalDistanceKm?: number
  totalBudgetInr?: number
  coverUrl?: string
  dayTitles?: string[]
  senderUid: string
  senderName: string
  senderUsername: string
  senderAvatarUrl?: string
  recipientUid: string
  recipientName: string
  recipientUsername: string
  recipientAvatarUrl?: string
  status: TripInviteStatus
  acceptedTripId?: string
  createdAtMs: number
  updatedAtMs: number
}

export interface SharedTripMember {
  uid: string
  tripId: string
  fullName: string
  username: string
  avatarUrl?: string
  role: 'owner' | 'buddy'
  status: 'joined' | 'pending' | 'declined'
  createdAtMs: number
  updatedAtMs: number
}

export interface SharedTripProgress {
  completedDays?: number[]
  completedHours?: string[]
}

export interface SharedTripRecord {
  id: string
  ownerUid: string
  ownerName: string
  ownerUsername: string
  ownerAvatarUrl?: string
  title: string
  destination: string
  country: string
  status: TripBuddyInvite['tripStatus']
  routeSummary: string
  origin: string
  mode: string
  flag: string
  startDate?: string
  endDate?: string
  durationDays: number
  totalDistanceKm: number
  totalBudgetInr: number
  coverUrl: string
  itinerary: any[]
  progress: SharedTripProgress
  memberUids: string[]
  invitedUids: string[]
}

export function sanitizeFirestoreDocId(raw: string, fallback = 'trip'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, BLUEPRINT_LIMITS.idMax)
  return cleaned && BLUEPRINT_LIMITS.idPattern.test(cleaned) ? cleaned : fallback
}

function safeOptionalHttpUrl(url?: string): string {
  const val = String(url || '').trim()
  if (!val || val.startsWith('data:') || val.length > BLUEPRINT_LIMITS.urlMax) return ''
  return val
}

function timestampToMs(val: unknown): number {
  if (!val) return 0
  if (typeof val === 'number') return val
  if (typeof (val as Timestamp)?.toMillis === 'function') {
    return (val as Timestamp).toMillis()
  }
  return 0
}

function mapInviteDoc(id: string, data: Record<string, any>): TripBuddyInvite {
  return {
    id: String(data.id || id),
    tripId: String(data.tripId || ''),
    tripTitle: String(data.tripTitle || data.tripDestination || 'Trip'),
    tripDestination: String(data.tripDestination || data.tripTitle || 'Destination'),
    tripCountry: String(data.tripCountry || ''),
    tripStatus: (data.tripStatus as TripBuddyInvite['tripStatus']) || 'Ongoing',
    routeSummary: typeof data.routeSummary === 'string' ? data.routeSummary : undefined,
    origin: typeof data.origin === 'string' ? data.origin : undefined,
    mode: typeof data.mode === 'string' ? data.mode : undefined,
    flag: typeof data.flag === 'string' ? data.flag : undefined,
    durationDays: typeof data.durationDays === 'number' ? data.durationDays : undefined,
    totalDistanceKm: typeof data.totalDistanceKm === 'number' ? data.totalDistanceKm : undefined,
    totalBudgetInr: typeof data.totalBudgetInr === 'number' ? data.totalBudgetInr : undefined,
    coverUrl: typeof data.coverUrl === 'string' ? data.coverUrl : undefined,
    dayTitles: Array.isArray(data.dayTitles) ? data.dayTitles.map(String) : undefined,
    senderUid: String(data.senderUid || ''),
    senderName: String(data.senderName || 'Traveler'),
    senderUsername: String(data.senderUsername || 'traveler'),
    senderAvatarUrl: typeof data.senderAvatarUrl === 'string' ? data.senderAvatarUrl : undefined,
    recipientUid: String(data.recipientUid || ''),
    recipientName: String(data.recipientName || 'Traveler'),
    recipientUsername: String(data.recipientUsername || 'traveler'),
    recipientAvatarUrl:
      typeof data.recipientAvatarUrl === 'string' ? data.recipientAvatarUrl : undefined,
    status: (data.status as TripInviteStatus) || 'pending',
    acceptedTripId: typeof data.acceptedTripId === 'string' ? data.acceptedTripId : undefined,
    createdAtMs: timestampToMs(data.createdAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  }
}

function serializeSharedItinerary(rawDays: any[]): string {
  if (!Array.isArray(rawDays) || rawDays.length === 0) return '[]'
  const compacted = rawDays.slice(0, 30).map((d: any, idx: number) => ({
    day: Number(d?.day || idx + 1) || idx + 1,
    title: String(d?.title || d?.route || `Day ${idx + 1}`).slice(0, 160),
    route: String(d?.route || '').slice(0, 200),
    distanceKm: Math.max(0, Number(d?.distanceKm || 0) || 0),
    cost: Math.max(0, Number(d?.cost || 0) || 0),
    activities: Array.isArray(d?.activities)
      ? d.activities.slice(0, 20).map((a: any) => String(a || '').slice(0, 240)).filter(Boolean)
      : Array.isArray(d?.main)
        ? d.main.slice(0, 20).map((a: any) => String(a || '').slice(0, 240)).filter(Boolean)
        : [],
    ...(d?.tip || d?.food ? { tip: String(d.tip || d.food).slice(0, 360) } : {}),
    ...(Array.isArray(d?.hourlySchedule) && d.hourlySchedule.length > 0
      ? {
          hourlySchedule: d.hourlySchedule.slice(0, 24).map((slot: any) => ({
            time: String(slot?.time || '').slice(0, 32),
            ...(slot?.endTime ? { endTime: String(slot.endTime).slice(0, 32) } : {}),
            ...(slot?.checkpoint ? { checkpoint: String(slot.checkpoint).slice(0, 80) } : {}),
            ...(slot?.location ? { location: String(slot.location).slice(0, 120) } : {}),
            title: String(slot?.title || '').slice(0, 120),
            guidance: String(slot?.guidance || '').slice(0, 360),
            ...(typeof slot?.costInr === 'number' && slot.costInr > 0 ? { costInr: slot.costInr } : {}),
          })),
        }
      : {}),
    ...(Array.isArray(d?.stops) && d.stops.length > 0
      ? {
          stops: d.stops.slice(0, 15).map((s: any) =>
            typeof s === 'string'
              ? s.slice(0, 120)
              : {
                  name: String(s?.name || '').slice(0, 120),
                  ...(typeof s?.lat === 'number' ? { lat: s.lat } : {}),
                  ...(typeof s?.lng === 'number' ? { lng: s.lng } : {}),
                }
          ),
        }
      : {}),
  }))
  const full = JSON.stringify(compacted)
  if (full.length <= 175000) return full
  const slim = compacted.map((d) => ({
    day: d.day,
    title: d.title,
    route: d.route,
    distanceKm: d.distanceKm,
    cost: d.cost,
    activities: d.activities.slice(0, 8),
    ...(d.tip ? { tip: d.tip.slice(0, 200) } : {}),
  }))
  const slimJson = JSON.stringify(slim)
  return slimJson.length <= 175000 ? slimJson : '[]'
}

export function parseSharedItinerary(json?: string): any[] {
  if (!json || typeof json !== 'string') return []
  try {
    const parsed = JSON.parse(json)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function parseSharedProgress(json?: string): SharedTripProgress {
  if (!json || typeof json !== 'string') return {}
  try {
    const parsed = JSON.parse(json)
    if (!parsed || typeof parsed !== 'object') return {}
    return {
      completedDays: Array.isArray(parsed.completedDays)
        ? parsed.completedDays.filter((n: any) => typeof n === 'number')
        : undefined,
      completedHours: Array.isArray(parsed.completedHours)
        ? parsed.completedHours.map(String)
        : undefined,
    }
  } catch {
    return {}
  }
}

export async function fetchSharedTripById(rawTripId: string): Promise<SharedTripRecord | null> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) return null
  const tripId = sanitizeFirestoreDocId(rawTripId, '')
  if (!tripId) return null
  try {
    const snap = await getDoc(doc(db, 'sharedTrips', tripId))
    if (!snap.exists()) return null
    const d = snap.data()
    return {
      id: String(d.id || snap.id),
      ownerUid: String(d.ownerUid || ''),
      ownerName: String(d.ownerName || 'Traveler'),
      ownerUsername: String(d.ownerUsername || 'traveler'),
      ownerAvatarUrl: d.ownerAvatarUrl ? String(d.ownerAvatarUrl) : undefined,
      title: String(d.title || d.destination || 'Trip'),
      destination: String(d.destination || d.title || 'Destination'),
      country: String(d.country || 'India'),
      status: (d.status as TripBuddyInvite['tripStatus']) || 'Ongoing',
      routeSummary: String(d.routeSummary || d.destination || ''),
      origin: String(d.origin || ''),
      mode: String(d.mode || 'TravelMate'),
      flag: String(d.flag || '🇮🇳'),
      startDate: d.startDate ? String(d.startDate) : undefined,
      endDate: d.endDate ? String(d.endDate) : undefined,
      durationDays: Number(d.durationDays || 1),
      totalDistanceKm: Number(d.totalDistanceKm || 0),
      totalBudgetInr: Number(d.totalBudgetInr || 0),
      coverUrl: String(d.coverUrl || ''),
      itinerary: parseSharedItinerary(d.itineraryJson),
      progress: parseSharedProgress(d.progressJson),
      memberUids: Array.isArray(d.memberUids) ? d.memberUids.map(String) : [],
      invitedUids: Array.isArray(d.invitedUids) ? d.invitedUids.map(String) : [],
    }
  } catch {
    return null
  }
}

export function subscribeToSharedTripMembers(
  rawTripId: string,
  viewerUid: string | undefined,
  onUpdate: (members: SharedTripMember[]) => void
): () => void {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser) || !viewerUid || fbUser.uid !== viewerUid) {
    onUpdate([])
    return () => {}
  }

  let cancelled = false
  let unsub: (() => void) | null = null
  const tripId = sanitizeFirestoreDocId(rawTripId, '')
  if (!tripId) {
    onUpdate([])
    return () => {}
  }

  void waitForFirestoreSubscriptionReady(viewerUid, () => cancelled).then((ready) => {
    if (cancelled || !ready) {
      if (!cancelled) onUpdate([])
      return
    }
    const membersQ = query(collection(db, 'sharedTrips', tripId, 'members'), limit(30))
    unsub = onSnapshot(
      membersQ,
      (snap) => {
        if (cancelled) return
        const list: SharedTripMember[] = snap.docs
          .map((d) => {
            const m = d.data()
            return {
              uid: String(m.uid || d.id),
              tripId: String(m.tripId || tripId),
              fullName: String(m.fullName || 'Traveler'),
              username: String(m.username || 'traveler'),
              avatarUrl: m.avatarUrl ? String(m.avatarUrl) : undefined,
              role: (m.role === 'owner' ? 'owner' : 'buddy') as 'owner' | 'buddy',
              status: (['joined', 'pending', 'declined'].includes(String(m.status))
                ? String(m.status)
                : 'pending') as 'joined' | 'pending' | 'declined',
              createdAtMs: timestampToMs(m.createdAt),
              updatedAtMs: timestampToMs(m.updatedAt),
            }
          })
          .sort((a, b) => {
            if (a.role !== b.role) return a.role === 'owner' ? -1 : 1
            const rank = (s: string) => (s === 'joined' ? 0 : s === 'pending' ? 1 : 2)
            return rank(a.status) - rank(b.status) || a.createdAtMs - b.createdAtMs
          })
        onUpdate(list)
      },
      () => {
        if (!cancelled) onUpdate([])
      }
    )
  })

  return () => {
    cancelled = true
    unsub?.()
  }
}

export async function syncSharedTripProgress(trip: any): Promise<void> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) return
  const sharedId = sanitizeFirestoreDocId(String(trip?.sourceTripId || trip?.id || ''), '')
  if (!sharedId) return
  try {
    const ref = doc(db, 'sharedTrips', sharedId)
    const snap = await getDoc(ref)
    if (!snap.exists()) return
    const progressJson = JSON.stringify({
      completedDays: Array.isArray(trip?.completedDays) ? trip.completedDays.slice(0, 365) : [],
      completedHours: Array.isArray(trip?.completedHours) ? trip.completedHours.slice(0, 200) : [],
    })
    if (progressJson.length > 19500) return
    await updateDoc(ref, {
      progressJson,
      updatedAt: serverTimestamp(),
    })
  } catch {
    // Non-shared trip or offline
  }
}

export async function resolveRemoteTripById(
  rawTripId: string,
  viewerUid?: string
): Promise<any | null> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) return null
  const uid = viewerUid || fbUser.uid
  const safeId = sanitizeFirestoreDocId(rawTripId, '')
  if (!safeId) return null

  const buildFromShared = (
    shared: SharedTripRecord,
    overrideId: string,
    extra: Record<string, any> = {}
  ) => ({
    id: overrideId,
    sourceTripId: shared.id,
    ownerId: uid,
    title: shared.title,
    destination: shared.destination,
    country: shared.country || 'India',
    status: shared.status || 'Ongoing',
    routeSummary: shared.routeSummary || shared.destination,
    route: shared.routeSummary || shared.destination,
    origin: shared.origin || '',
    mode: shared.mode || 'TravelMate',
    flag: shared.flag || '🇮🇳',
    startDate: shared.startDate,
    endDate: shared.endDate,
    daysCount: Math.max(1, shared.durationDays || shared.itinerary.length || 1),
    totalDistanceKm: shared.totalDistanceKm || 0,
    totalBudget: shared.totalBudgetInr || 0,
    totalCost: shared.totalBudgetInr || 0,
    coverImage: shared.coverUrl || undefined,
    image: shared.coverUrl || undefined,
    completedDays: shared.progress.completedDays || [],
    completedHours: shared.progress.completedHours || [],
    itinerary:
      shared.itinerary.length > 0
        ? shared.itinerary
        : Array.from({ length: Math.max(1, shared.durationDays || 1) }, (_, i) => ({
            day: i + 1,
            title: `Day ${i + 1}: ${shared.destination}`,
            route: shared.routeSummary || shared.destination,
            distanceKm: Math.round((shared.totalDistanceKm || 0) / Math.max(1, shared.durationDays || 1)),
            cost: Math.round((shared.totalBudgetInr || 0) / Math.max(1, shared.durationDays || 1)),
            activities: [],
          })),
    ...extra,
  })

  // 1. Check user's own synced trip doc in Firestore
  try {
    const userTripSnap = await getDoc(doc(db, 'users', uid, 'trips', safeId))
    if (userTripSnap.exists()) {
      const data = userTripSnap.data()
      const linkedSharedId = data.sourceTripId
        ? String(data.sourceTripId)
        : data.sharedFromUid
          ? ''
          : safeId
      if (linkedSharedId) {
        const shared = await fetchSharedTripById(linkedSharedId)
        if (shared) {
          return buildFromShared(shared, String(data.id || safeId), {
            status: data.status || shared.status,
            sharedFromUid: data.sharedFromUid ? String(data.sharedFromUid) : undefined,
            sharedFromName: data.sharedFromName ? String(data.sharedFromName) : undefined,
          })
        }
      }
      const daysCount = Math.max(1, Number(data.durationDays || 1))
      return {
        id: String(data.id || safeId),
        sourceTripId: data.sourceTripId ? String(data.sourceTripId) : undefined,
        ownerId: uid,
        title: String(data.title || data.destination || 'Trip'),
        destination: String(data.destination || data.title || 'Destination'),
        country: String(data.country || 'India'),
        status: String(data.status || 'Ongoing'),
        routeSummary: data.routeSummary ? String(data.routeSummary) : undefined,
        route: data.routeSummary ? String(data.routeSummary) : undefined,
        origin: data.origin ? String(data.origin) : undefined,
        mode: data.mode ? String(data.mode) : undefined,
        flag: data.flag ? String(data.flag) : undefined,
        daysCount,
        totalDistanceKm: Number(data.totalDistanceKm || 0),
        totalBudget: Number(data.totalBudgetInr || 0),
        totalCost: Number(data.totalBudgetInr || 0),
        coverImage: data.coverUrl ? String(data.coverUrl) : undefined,
        sharedFromUid: data.sharedFromUid ? String(data.sharedFromUid) : undefined,
        sharedFromName: data.sharedFromName ? String(data.sharedFromName) : undefined,
        itinerary: Array.from({ length: Math.min(30, daysCount) }, (_, i) => ({
          day: i + 1,
          title: `Day ${i + 1}: ${String(data.destination || 'Explore')}`,
          route: String(data.routeSummary || data.destination || ''),
          distanceKm: Math.round(Number(data.totalDistanceKm || 0) / daysCount),
          cost: Math.round(Number(data.totalBudgetInr || 0) / daysCount),
          activities: [],
        })),
      }
    }
  } catch {}

  // 2. Check /sharedTrips/{safeId} directly (creator, joined buddy, or invited preview)
  const directShared = await fetchSharedTripById(safeId)
  if (directShared) {
    const isCreator = directShared.ownerUid === uid
    return buildFromShared(directShared, safeId, {
      ...(!isCreator
        ? {
            sharedFromUid: directShared.ownerUid,
            sharedFromName: directShared.ownerName,
          }
        : {}),
    })
  }

  return null
}

export async function searchTravelMateAccounts(
  rawQuery: string,
  excludeUid?: string
): Promise<TravelerBuddyAccount[]> {
  try {
    await auth.authStateReady()
  } catch {}

  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) {
    return []
  }

  const ready = await waitForFirestoreSubscriptionReady(fbUser.uid)
  if (!ready) {
    return []
  }

  const resultsMap = new Map<string, { account: TravelerBuddyAccount; score: number; updatedMs: number }>()
  const trimmed = rawQuery.trim()
  const normalized = trimmed.replace(/^@+/, '').toLowerCase()
  const collapsed = normalized.replace(/[^a-z0-9]/g, '')

  const upsertCandidate = (
    account: TravelerBuddyAccount,
    score: number,
    updatedMs = 0
  ) => {
    const existing = resultsMap.get(account.uid)
    if (!existing || score > existing.score) {
      resultsMap.set(account.uid, {
        account,
        score,
        updatedMs: Math.max(updatedMs, existing?.updatedMs || 0),
      })
    }
  }

  // 1. Privacy-preserving exact email SHA-256 lookup
  if (trimmed.includes('@') && trimmed.includes('.') && typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const emailHash = await hashEmailSha256(trimmed)
      if (/^[a-f0-9]{64}$/.test(emailHash)) {
        const snap = await getDoc(doc(db, 'emailLookup', emailHash))
        if (snap.exists()) {
          const d = snap.data()
          const uid = String(d.uid || '')
          if (uid && uid !== excludeUid) {
            upsertCandidate(
              {
                uid,
                fullName: String(d.fullName || 'Traveler'),
                username: String(d.username || 'traveler'),
                avatarUrl: d.avatarUrl ? String(d.avatarUrl) : undefined,
              },
              120
            )
          }
        }
      }
    } catch (error) {
      if (!isOfflineError(error)) {
        handleFirestoreError(error, OperationType.GET, 'emailLookup')
      }
    }
  }

  // 1b. Direct TravelMate User ID lookup (respecting isDiscoverable == true in rules)
  const cleanUidCandidate = trimmed.replace(/^@+/, '')
  if (
    BLUEPRINT_LIMITS.idPattern.test(cleanUidCandidate) &&
    cleanUidCandidate.length >= 6 &&
    cleanUidCandidate !== excludeUid &&
    !resultsMap.has(cleanUidCandidate)
  ) {
    try {
      const uidSnap = await getDoc(doc(db, 'travelerDirectory', cleanUidCandidate))
      if (uidSnap.exists()) {
        const d = uidSnap.data()
        if (d?.isDiscoverable === true) {
          const uid = String(d.uid || uidSnap.id)
          upsertCandidate(
            {
              uid,
              fullName: String(d.fullName || 'Traveler'),
              username: String(d.username || 'traveler'),
              avatarUrl: sanitizeProfileImageForDisplay(d.avatarUrl) || undefined,
              coverUrl: sanitizeProfileImageForDisplay(d.coverUrl) || undefined,
              location: d.location ? String(d.location) : undefined,
            },
            110,
            timestampToMs(d.updatedAt)
          )
        }
      }
    } catch (error) {
      if (!isOfflineError(error)) {
        // Non-discoverable or permission-denied UID lookups should silently skip
      }
    }
  }

  // 1c. Exact lowercase username/fullName directory queries (works even beyond list limit)
  if (normalized.length >= 2) {
    const exactQueries = [
      query(
        collection(db, 'travelerDirectory'),
        where('isDiscoverable', '==', true),
        where('usernameLower', '==', normalized),
        limit(10)
      ),
      query(
        collection(db, 'travelerDirectory'),
        where('isDiscoverable', '==', true),
        where('fullNameLower', '==', normalized),
        limit(10)
      ),
    ]
    for (const exactQ of exactQueries) {
      try {
        const exactSnap = await getDocs(exactQ)
        exactSnap.docs.forEach((docSnap) => {
          const d = docSnap.data()
          const uid = String(d.uid || docSnap.id)
          if (!uid || uid === excludeUid) return
          upsertCandidate(
            {
              uid,
              fullName: String(d.fullName || 'Traveler'),
              username: String(d.username || 'traveler'),
              avatarUrl: sanitizeProfileImageForDisplay(d.avatarUrl) || undefined,
              coverUrl: sanitizeProfileImageForDisplay(d.coverUrl) || undefined,
              location: d.location ? String(d.location) : undefined,
            },
            105,
            timestampToMs(d.updatedAt)
          )
        })
      } catch {
        // Fallback silently to the general discoverable directory scan below
      }
    }
  }

  // 2. Discoverable TravelMate directory query (PII-free)
  try {
    const q = query(
      collection(db, 'travelerDirectory'),
      where('isDiscoverable', '==', true),
      limit(200)
    )
    let snap
    try {
      snap = await getDocs(q)
    } catch (firstErr) {
      const code = String((firstErr as any)?.code || '').toLowerCase()
      if (code === 'permission-denied') {
        try {
          await fbUser.getIdTokenResult(true)
        } catch {}
        snap = await getDocs(q)
      } else {
        throw firstErr
      }
    }
    snap.docs.forEach((docSnap) => {
      const d = docSnap.data()
      const uid = String(d.uid || docSnap.id)
      if (!uid || uid === excludeUid) return
      const fullName = String(d.fullName || 'Traveler')
      const username = String(d.username || 'traveler')
      const location = String(d.location || '')
      const updatedMs = timestampToMs(d.updatedAt)

      const lowerUid = uid.toLowerCase()
      const lowerUser = username.replace(/^@+/, '').toLowerCase()
      const lowerName = fullName.toLowerCase()
      const lowerLoc = location.toLowerCase()

      let score = 0
      if (!normalized) {
        score = 10
      } else if (lowerUid === normalized || lowerUser === normalized || lowerName === normalized) {
        score = 100
      } else if (lowerUser.startsWith(normalized) || lowerName.startsWith(normalized)) {
        score = 80
      } else if (
        lowerUid.includes(normalized) ||
        lowerUser.includes(normalized) ||
        lowerName.includes(normalized) ||
        lowerLoc.includes(normalized)
      ) {
        score = 60
      } else if (collapsed.length >= 2) {
        const collapsedUser = lowerUser.replace(/[^a-z0-9]/g, '')
        const collapsedName = lowerName.replace(/[^a-z0-9]/g, '')
        const collapsedLoc = lowerLoc.replace(/[^a-z0-9]/g, '')
        if (collapsedUser === collapsed || collapsedName === collapsed) {
          score = 75
        } else if (
          collapsedUser.includes(collapsed) ||
          collapsedName.includes(collapsed) ||
          collapsedLoc.includes(collapsed)
        ) {
          score = 45
        }
      }

      if (score > 0) {
        upsertCandidate(
          {
            uid,
            fullName,
            username,
            avatarUrl: sanitizeProfileImageForDisplay(d.avatarUrl) || undefined,
            coverUrl: sanitizeProfileImageForDisplay(d.coverUrl) || undefined,
            location: location || undefined,
          },
          score,
          updatedMs
        )
      }
    })
  } catch (error) {
    if (!isOfflineError(error) && resultsMap.size === 0) {
      handleFirestoreError(error, OperationType.LIST, 'travelerDirectory')
    }
  }

  const ranked = Array.from(resultsMap.values())
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return b.updatedMs - a.updatedMs
    })
    .slice(0, 50)
    .map((item) => item.account)

  // Hydrate uploaded device photos stored in profileMedia for top matching accounts
  const mediaTargets = ranked.slice(0, 12).filter((acct) => !acct.avatarUrl || !acct.coverUrl)
  if (mediaTargets.length > 0) {
    await Promise.all(
      mediaTargets.map(async (acct) => {
        const media = await fetchProfileMedia(acct.uid)
        if (!acct.avatarUrl && media.avatarData) acct.avatarUrl = media.avatarData
        if (!acct.coverUrl && media.coverData) acct.coverUrl = media.coverData
      })
    )
  }

  return ranked
}

export function subscribeToTripBuddies(
  rawTripId: string,
  viewerUid: string | undefined,
  onUpdate: (invites: TripBuddyInvite[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser) || !viewerUid || fbUser.uid !== viewerUid) {
    onUpdate([])
    return () => {}
  }

  let cancelled = false
  let unsubSent: (() => void) | null = null
  let unsubRecv: (() => void) | null = null

  const tripId = sanitizeFirestoreDocId(rawTripId)
  const sentMap = new Map<string, TripBuddyInvite>()
  const receivedMap = new Map<string, TripBuddyInvite>()

  const emit = () => {
    if (cancelled) return
    const merged = new Map<string, TripBuddyInvite>([...receivedMap, ...sentMap])
    const sorted = Array.from(merged.values()).sort((a, b) => b.createdAtMs - a.createdAtMs)
    onUpdate(sorted)
  }

  void waitForFirestoreSubscriptionReady(viewerUid, () => cancelled).then((ready) => {
    if (cancelled) return
    if (!ready) {
      onUpdate([])
      return
    }

    const sentQ = query(
      collection(db, 'tripInvites'),
      where('senderUid', '==', viewerUid),
      where('tripId', '==', tripId),
      limit(40)
    )
    const recvQ = query(
      collection(db, 'tripInvites'),
      where('recipientUid', '==', viewerUid),
      where('tripId', '==', tripId),
      limit(40)
    )

    unsubSent = onSnapshot(
      sentQ,
      (snap) => {
        sentMap.clear()
        snap.docs.forEach((d) => sentMap.set(d.id, mapInviteDoc(d.id, d.data())))
        emit()
      },
      (error) => {
        if (
          cancelled ||
          isOfflineError(error) ||
          !auth.currentUser ||
          auth.currentUser.uid !== viewerUid ||
          !isFirebaseAccountEligibleForFirestore(auth.currentUser)
        ) {
          return
        }
        if (onError) onError(error)
        else handleFirestoreError(error, OperationType.LIST, 'tripInvites')
      }
    )

    unsubRecv = onSnapshot(
      recvQ,
      (snap) => {
        receivedMap.clear()
        snap.docs.forEach((d) => receivedMap.set(d.id, mapInviteDoc(d.id, d.data())))
        emit()
      },
      (error) => {
        if (
          cancelled ||
          isOfflineError(error) ||
          !auth.currentUser ||
          auth.currentUser.uid !== viewerUid ||
          !isFirebaseAccountEligibleForFirestore(auth.currentUser)
        ) {
          return
        }
        if (onError) onError(error)
        else handleFirestoreError(error, OperationType.LIST, 'tripInvites')
      }
    )
  })

  return () => {
    cancelled = true
    unsubSent?.()
    unsubRecv?.()
  }
}

export function subscribeToTripNotifications(
  viewerUid: string | undefined,
  onUpdate: (incoming: TripBuddyInvite[], sentAccepted: TripBuddyInvite[]) => void
): () => void {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser) || !viewerUid || fbUser.uid !== viewerUid) {
    onUpdate([], [])
    return () => {}
  }

  let cancelled = false
  let unsubRecv: (() => void) | null = null
  let unsubSent: (() => void) | null = null
  let incomingList: TripBuddyInvite[] = []
  let sentAcceptedList: TripBuddyInvite[] = []

  const emit = () => {
    if (cancelled) return
    onUpdate(incomingList, sentAcceptedList)
  }

  void waitForFirestoreSubscriptionReady(viewerUid, () => cancelled).then((ready) => {
    if (cancelled) return
    if (!ready) {
      onUpdate([], [])
      return
    }

    const recvQ = query(
      collection(db, 'tripInvites'),
      where('recipientUid', '==', viewerUid),
      limit(50)
    )
    const sentQ = query(
      collection(db, 'tripInvites'),
      where('senderUid', '==', viewerUid),
      limit(50)
    )

    unsubRecv = onSnapshot(
      recvQ,
      (snap) => {
        incomingList = snap.docs
          .map((d) => mapInviteDoc(d.id, d.data()))
          .sort((a, b) => b.createdAtMs - a.createdAtMs)
        emit()
      },
      (error) => {
        if (
          cancelled ||
          isOfflineError(error) ||
          !auth.currentUser ||
          auth.currentUser.uid !== viewerUid ||
          !isFirebaseAccountEligibleForFirestore(auth.currentUser)
        ) {
          return
        }
        handleFirestoreError(error, OperationType.LIST, 'tripInvites')
      }
    )

    unsubSent = onSnapshot(
      sentQ,
      (snap) => {
        sentAcceptedList = snap.docs
          .map((d) => mapInviteDoc(d.id, d.data()))
          .filter((inv) => inv.status === 'accepted' || inv.status === 'declined')
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        emit()
      },
      (error) => {
        if (
          cancelled ||
          isOfflineError(error) ||
          !auth.currentUser ||
          auth.currentUser.uid !== viewerUid ||
          !isFirebaseAccountEligibleForFirestore(auth.currentUser)
        ) {
          return
        }
        handleFirestoreError(error, OperationType.LIST, 'tripInvites')
      }
    )
  })

  return () => {
    cancelled = true
    unsubRecv?.()
    unsubSent?.()
  }
}

export async function sendTripBuddyInvite({
  trip,
  isOngoing,
  recipient,
}: {
  trip: any
  isOngoing: boolean
  recipient: TravelerBuddyAccount
}): Promise<TripBuddyInvite> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) {
    throw new Error('Please sign in with a verified TravelMate account to invite buddies.')
  }
  if (recipient.uid === fbUser.uid) {
    throw new Error('You cannot add yourself as a trip buddy.')
  }

  await ensureUserFirestoreDocs(fbUser)
  await waitForUserSync(fbUser.uid)

  const { profile } = await loadUserProfile({
    id: fbUser.uid,
    email: fbUser.email || undefined,
    user_metadata: {
      full_name: fbUser.displayName || undefined,
      avatar_url: fbUser.photoURL || undefined,
    },
  })

  const rawTripId = String(trip?.sourceTripId || trip?.id || trip?.destination || trip?.title || 'trip')
  const tripId = sanitizeFirestoreDocId(rawTripId)
  const inviteId = sanitizeFirestoreDocId(
    `${tripId.slice(0, 56)}_${fbUser.uid.slice(0, 28)}_${recipient.uid.slice(0, 28)}`
  )

  const inviteRef = doc(db, 'tripInvites', inviteId)
  try {
    const existingSnap = await getDoc(inviteRef)
    if (existingSnap.exists()) {
      const ex = existingSnap.data()
      if (ex?.status === 'pending') {
        throw new Error(`${recipient.fullName} already has a pending invite for this trip.`)
      }
      if (ex?.status === 'accepted') {
        throw new Error(`${recipient.fullName} has already joined this trip.`)
      }
      // Re-inviting after decline: remove declined doc first so create rules stay crisp
      await deleteDoc(inviteRef)
    }
  } catch (err) {
    if (err instanceof Error && (err.message.includes('pending') || err.message.includes('joined'))) {
      throw err
    }
    if (!isOfflineError(err)) {
      handleFirestoreError(err, OperationType.GET, `tripInvites/${inviteId}`)
    }
  }

  const tripStatus: TripBuddyInvite['tripStatus'] =
    !isOngoing || String(trip?.status || '').toLowerCase() === 'completed'
      ? 'Completed'
      : 'Ongoing'

  const destination = String(trip?.destination || trip?.name || trip?.title || 'Trip')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.destinationMax) || 'Trip'
  const tripTitle = String(trip?.title || destination)
    .trim()
    .slice(0, BLUEPRINT_LIMITS.tripTitleMax) || destination
  const tripCountry = String(trip?.country || 'India')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.countryMax)
  const routeSummary = String(
    trip?.routeSummary ||
      trip?.route ||
      (trip?.origin ? `${trip.origin} → ${destination}` : destination)
  )
    .trim()
    .slice(0, 200)
  const origin = String(trip?.origin || '').trim().slice(0, 120)
  const mode = String(trip?.mode || trip?.pace || 'TravelMate').trim().slice(0, 40)
  const flag = String(trip?.flag || '🇮🇳').trim().slice(0, 16)

  const rawDays: any[] = Array.isArray(trip?.itinerary)
    ? trip.itinerary
    : Array.isArray(trip?.days)
      ? trip.days
      : Array.isArray(trip?.itineraryWeather)
        ? trip.itineraryWeather
        : []

  const durationDays = Math.max(
    1,
    Math.min(
      365,
      Number(trip?.daysCount || trip?.duration_days || trip?.days || rawDays.length || 1) || 1
    )
  )
  const totalDistanceKm = Math.max(0, Math.min(100000, Number(getAccurateTripDistanceKm(trip)) || 0))
  const totalBudgetInr = Math.max(
    0,
    Math.min(
      100000000,
      Number(trip?.totalCost || trip?.totalBudgetInr || trip?.totalBudget || 0) || 0
    )
  )
  const coverUrl = safeOptionalHttpUrl(resolveTripCoverImage(trip))

  const dayTitles = rawDays
    .slice(0, 30)
    .map((d: any, idx: number) =>
      String(d?.title || d?.route || `Day ${d?.day || idx + 1}`).trim().slice(0, 160)
    )
    .filter(Boolean)

  const senderName = (profile.full_name || fbUser.displayName || 'Traveler')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.fullNameMax) || 'Traveler'
  const senderUsername = sanitizeUsername(profile.username || senderName, fbUser.uid)
  const senderAvatarUrl = safeOptionalHttpUrl(profile.avatar_url || fbUser.photoURL || '')

  const recipientName = recipient.fullName.trim().slice(0, BLUEPRINT_LIMITS.fullNameMax) || 'Traveler'
  const recipientUsername = sanitizeUsername(recipient.username || recipientName, recipient.uid)
  const recipientAvatarUrl = safeOptionalHttpUrl(recipient.avatarUrl || '')

  const payload = {
    id: inviteId,
    tripId,
    tripTitle,
    tripDestination: destination,
    tripCountry,
    tripStatus,
    routeSummary,
    origin,
    mode,
    flag,
    durationDays,
    totalDistanceKm,
    totalBudgetInr,
    coverUrl,
    dayTitles,
    senderUid: fbUser.uid,
    senderName,
    senderUsername,
    senderAvatarUrl,
    recipientUid: recipient.uid,
    recipientName,
    recipientUsername,
    recipientAvatarUrl,
    status: 'pending' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }

  const ownTripDocId = sanitizeFirestoreDocId(String(trip?.id || tripId))
  if (!trip?.sourceTripId && ownTripDocId) {
    try {
      const ownTripRef = doc(db, 'users', fbUser.uid, 'trips', ownTripDocId)
      const ownTripSnap = await getDoc(ownTripRef)
      if (!ownTripSnap.exists()) {
        await setDoc(ownTripRef, buildSafeFirestoreTripPayload(fbUser.uid, { ...trip, id: ownTripDocId, status: tripStatus }))
      }
    } catch {}
  }

  // Upsert /sharedTrips/{tripId} so every buddy gets the full itinerary and shared member roster
  const sharedTripRef = doc(db, 'sharedTrips', tripId)
  const itineraryJson = serializeSharedItinerary(rawDays)
  const startDate = String(trip?.startDate || '').trim().slice(0, 40)
  const endDate = String(trip?.endDate || '').trim().slice(0, 40)
  try {
    const sharedSnap = await getDoc(sharedTripRef)
    if (!sharedSnap.exists()) {
      await setDoc(sharedTripRef, {
        id: tripId,
        ownerUid: fbUser.uid,
        ownerName: senderName,
        ownerUsername: senderUsername,
        ownerAvatarUrl: senderAvatarUrl,
        title: tripTitle,
        destination,
        country: tripCountry,
        status: tripStatus,
        routeSummary,
        origin,
        mode,
        flag,
        startDate,
        endDate,
        durationDays,
        totalDistanceKm,
        totalBudgetInr,
        coverUrl,
        itineraryJson,
        progressJson: JSON.stringify({
          completedDays: Array.isArray(trip?.completedDays) ? trip.completedDays.slice(0, 365) : [],
          completedHours: Array.isArray(trip?.completedHours) ? trip.completedHours.slice(0, 200) : [],
        }),
        memberUids: [fbUser.uid],
        invitedUids: [recipient.uid],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
      await setDoc(doc(db, 'sharedTrips', tripId, 'members', fbUser.uid), {
        uid: fbUser.uid,
        tripId,
        fullName: senderName,
        username: senderUsername,
        avatarUrl: senderAvatarUrl,
        role: 'owner',
        status: 'joined',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    } else {
      const sData = sharedSnap.data()
      if (sData.ownerUid === fbUser.uid) {
        await updateDoc(sharedTripRef, {
          title: tripTitle,
          destination,
          country: tripCountry,
          status: tripStatus,
          routeSummary,
          origin,
          mode,
          flag,
          startDate,
          endDate,
          durationDays,
          totalDistanceKm,
          totalBudgetInr,
          coverUrl,
          itineraryJson,
          invitedUids: arrayUnion(recipient.uid),
          updatedAt: serverTimestamp(),
        })
      } else {
        await updateDoc(sharedTripRef, {
          invitedUids: arrayUnion(recipient.uid),
          updatedAt: serverTimestamp(),
        })
      }
    }

    const recipientMemberRef = doc(db, 'sharedTrips', tripId, 'members', recipient.uid)
    const memberSnap = await getDoc(recipientMemberRef)
    if (!memberSnap.exists()) {
      await setDoc(recipientMemberRef, {
        uid: recipient.uid,
        tripId,
        fullName: recipientName,
        username: recipientUsername,
        avatarUrl: recipientAvatarUrl,
        role: 'buddy',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    } else if (memberSnap.data()?.status === 'declined') {
      await updateDoc(recipientMemberRef, {
        fullName: recipientName,
        username: recipientUsername,
        avatarUrl: recipientAvatarUrl,
        status: 'pending',
        updatedAt: serverTimestamp(),
      })
    }
  } catch (err) {
    if (!isOfflineError(err)) {
      console.warn('Could not sync sharedTrip snapshot:', err)
    }
  }

  try {
    await setDoc(inviteRef, payload)
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tripInvites/${inviteId}`)
  }

  return {
    ...payload,
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  }
}

export async function cancelTripBuddyInvite(
  inviteId: string,
  tripId?: string,
  recipientUid?: string
): Promise<void> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) return
  const safeId = sanitizeFirestoreDocId(inviteId)
  try {
    await deleteDoc(doc(db, 'tripInvites', safeId))
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tripInvites/${safeId}`)
  }
  if (tripId && recipientUid) {
    try {
      await deleteDoc(
        doc(db, 'sharedTrips', sanitizeFirestoreDocId(tripId), 'members', sanitizeFirestoreDocId(recipientUid))
      )
    } catch {}
  }
}

export async function respondToTripBuddyInvite(
  invite: TripBuddyInvite,
  decision: 'accepted' | 'declined'
): Promise<{ addedTrip?: any }> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) {
    throw new Error('Please sign in with a verified TravelMate account to respond.')
  }
  if (fbUser.uid !== invite.recipientUid) {
    throw new Error('Only the invited buddy can respond to this trip invite.')
  }

  await ensureUserFirestoreDocs(fbUser)
  await waitForUserSync(fbUser.uid)

  const inviteRef = doc(db, 'tripInvites', invite.id)

  if (decision === 'declined') {
    try {
      await updateDoc(inviteRef, {
        status: 'declined',
        updatedAt: serverTimestamp(),
      })
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tripInvites/${invite.id}`)
    }
    try {
      const memberRef = doc(db, 'sharedTrips', sanitizeFirestoreDocId(invite.tripId), 'members', fbUser.uid)
      const memberSnap = await getDoc(memberRef)
      if (memberSnap.exists()) {
        await updateDoc(memberRef, {
          status: 'declined',
          updatedAt: serverTimestamp(),
        })
      }
    } catch {}
    return {}
  }

  const sharedTripId = sanitizeFirestoreDocId(invite.tripId)
  const sharedTrip = await fetchSharedTripById(sharedTripId)

  const acceptedTripId = sanitizeFirestoreDocId(
    `shared_${invite.tripId.slice(0, 64)}_${invite.senderUid.slice(0, 24)}`
  )
  const recipientTripRef = doc(db, 'users', fbUser.uid, 'trips', acceptedTripId)
  const durationDays = Math.max(1, Number(sharedTrip?.durationDays || invite.durationDays || 1))
  const totalDistanceKm = Math.max(0, Number(sharedTrip?.totalDistanceKm ?? invite.totalDistanceKm ?? 0))
  const totalBudgetInr = Math.max(0, Number(sharedTrip?.totalBudgetInr ?? invite.totalBudgetInr ?? 25000))
  const coverUrl = safeOptionalHttpUrl(sharedTrip?.coverUrl || invite.coverUrl)

  const { profile: recipientProfile } = await loadUserProfile({
    id: fbUser.uid,
    email: fbUser.email || undefined,
    user_metadata: {
      full_name: fbUser.displayName || undefined,
      avatar_url: fbUser.photoURL || undefined,
    },
  })
  const recipientFullName =
    (recipientProfile.full_name || fbUser.displayName || invite.recipientName || 'Traveler')
      .trim()
      .slice(0, BLUEPRINT_LIMITS.fullNameMax) || 'Traveler'
  const recipientUsername = sanitizeUsername(
    recipientProfile.username || invite.recipientUsername || recipientFullName,
    fbUser.uid
  )
  const recipientAvatarUrl = safeOptionalHttpUrl(
    recipientProfile.avatar_url || fbUser.photoURL || invite.recipientAvatarUrl || ''
  )

  const batch = writeBatch(db)
  batch.set(recipientTripRef, {
    id: acceptedTripId,
    ownerId: fbUser.uid,
    title: (sharedTrip?.title || invite.tripTitle).slice(0, BLUEPRINT_LIMITS.tripTitleMax),
    destination: (sharedTrip?.destination || invite.tripDestination).slice(0, BLUEPRINT_LIMITS.destinationMax),
    country: (sharedTrip?.country || invite.tripCountry || 'India').slice(0, BLUEPRINT_LIMITS.countryMax),
    status: sharedTrip?.status || invite.tripStatus,
    totalDistanceKm,
    durationDays,
    totalBudgetInr,
    coverUrl,
    routeSummary: (sharedTrip?.routeSummary || invite.routeSummary || invite.tripDestination).slice(0, 200),
    origin: (sharedTrip?.origin || invite.origin || '').slice(0, 120),
    mode: (sharedTrip?.mode || invite.mode || 'TravelMate').slice(0, 40),
    flag: (sharedTrip?.flag || invite.flag || '🇮🇳').slice(0, 16),
    sourceTripId: sharedTripId,
    sharedFromUid: invite.senderUid,
    sharedFromName: invite.senderName.slice(0, BLUEPRINT_LIMITS.fullNameMax),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  batch.update(inviteRef, {
    status: 'accepted',
    acceptedTripId,
    updatedAt: serverTimestamp(),
  })

  if (sharedTrip) {
    batch.update(doc(db, 'sharedTrips', sharedTripId), {
      memberUids: arrayUnion(fbUser.uid),
      updatedAt: serverTimestamp(),
    })
    try {
      const memberRef = doc(db, 'sharedTrips', sharedTripId, 'members', fbUser.uid)
      const memberSnap = await getDoc(memberRef)
      if (memberSnap.exists()) {
        batch.update(memberRef, {
          fullName: recipientFullName,
          username: recipientUsername,
          avatarUrl: recipientAvatarUrl,
          status: 'joined',
          updatedAt: serverTimestamp(),
        })
      }
    } catch {}
  }

  try {
    await batch.commit()
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tripInvites/${invite.id}`)
  }

  const dayList =
    Array.isArray(invite.dayTitles) && invite.dayTitles.length > 0
      ? invite.dayTitles
      : Array.from({ length: durationDays }, (_, i) => `Day ${i + 1}: ${invite.tripDestination}`)

  const hydratedItinerary =
    sharedTrip && sharedTrip.itinerary.length > 0
      ? sharedTrip.itinerary
      : dayList.map((t, i) => ({
          day: i + 1,
          title: t,
          route: invite.routeSummary || invite.tripDestination,
          distanceKm: Math.round(totalDistanceKm / Math.max(1, dayList.length)),
          cost: Math.round(totalBudgetInr / Math.max(1, dayList.length)),
          activities: [t],
          tip: `Shared by ${invite.senderName} (@${invite.senderUsername})`,
        }))

  const localTripPayload = {
    id: acceptedTripId,
    sourceTripId: sharedTripId,
    ownerId: fbUser.uid,
    title: sharedTrip?.title || invite.tripTitle,
    destination: sharedTrip?.destination || invite.tripDestination,
    country: sharedTrip?.country || invite.tripCountry || 'India',
    status: sharedTrip?.status || invite.tripStatus,
    routeSummary: sharedTrip?.routeSummary || invite.routeSummary || invite.tripDestination,
    route: sharedTrip?.routeSummary || invite.routeSummary || invite.tripDestination,
    origin: sharedTrip?.origin || invite.origin || '',
    mode: sharedTrip?.mode || invite.mode || 'TravelMate',
    flag: sharedTrip?.flag || invite.flag || '🇮🇳',
    startDate: sharedTrip?.startDate,
    endDate: sharedTrip?.endDate,
    daysCount: durationDays,
    totalDistanceKm,
    totalBudget: totalBudgetInr,
    totalCost: totalBudgetInr,
    coverImage: coverUrl || undefined,
    image: coverUrl || undefined,
    sharedFromUid: invite.senderUid,
    sharedFromName: invite.senderName,
    completedDays: sharedTrip?.progress.completedDays || [],
    completedHours: sharedTrip?.progress.completedHours || [],
    itinerary: hydratedItinerary,
    ...(invite.tripStatus === 'Completed' ? { completedAt: new Date().toISOString() } : {}),
  }

  const addedTrip = addAcceptedTripToStorage(localTripPayload, fbUser.uid)
  return { addedTrip }
}
