import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore'
import { DESTINATION_COVERS } from './destinationCovers'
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
import { sanitizeFirestoreDocId } from './tripBuddies'
import {
  ensureUserFirestoreDocs,
  getDocPreferServer,
  isFirebaseAccountEligibleForFirestore,
  isOfflineError,
  sanitizeUsername,
  waitForUserSync,
} from './userSync'
import { findCuratedPublicFigure } from './publicFigures'

export interface FollowUserEntry {
  uid: string
  fullName: string
  username: string
  avatarUrl?: string
  location?: string
  bio?: string
  coverUrl?: string
  createdAt?: string
  updatedAtMs?: number
  isVerified?: boolean
  isPublicFigure?: boolean
  category?: string
  followersLabel?: string
}

interface StoredFollowState {
  initialized: boolean
  followers: FollowUserEntry[]
  following: FollowUserEntry[]
}

const FOLLOW_STORAGE_PREFIX = 'travelmate_follow_graph_v2_'

const SEED_DISCOVERABLE_TRAVELERS: FollowUserEntry[] = [
  {
    uid: 'seed_friend_priya',
    fullName: 'Priya Kapoor',
    username: 'priya_wanders',
    avatarUrl: DESTINATION_COVERS.ladakh,
    coverUrl: DESTINATION_COVERS.ladakh,
    location: 'Manali, India',
    bio: 'Mountain passes, slow trains, and early sunrise trails across Himachal and Ladakh.',
  },
  {
    uid: 'seed_friend_aarav',
    fullName: 'Aarav Mehta',
    username: 'aarav_trails',
    avatarUrl: DESTINATION_COVERS.kedarnath,
    coverUrl: DESTINATION_COVERS.kedarnath,
    location: 'Pune, India',
    bio: 'High-altitude trekker, road-trip planner, and Himalayan temple trail storyteller.',
  },
  {
    uid: 'seed_friend_rohan',
    fullName: 'Rohan Desai',
    username: 'sunsets_south',
    avatarUrl: DESTINATION_COVERS.goa,
    coverUrl: DESTINATION_COVERS.goa,
    location: 'Goa, India',
    bio: 'Coastal drives, Konkan hidden coves, and heritage lanes along the Western Ghats.',
  },
  {
    uid: 'seed_clara_noah',
    fullName: 'Clara & Noah',
    username: 'alpine_frames',
    avatarUrl: DESTINATION_COVERS.swiss,
    coverUrl: DESTINATION_COVERS.swiss,
    location: 'Zermatt, Switzerland',
    bio: 'Two visual storytellers documenting scenic rail journeys and alpine ridges.',
  },
  {
    uid: 'ananya-sharma',
    fullName: 'Ananya Sharma',
    username: 'ananya_writes',
    avatarUrl: DESTINATION_COVERS.amalfi,
    coverUrl: DESTINATION_COVERS.amalfi,
    location: 'Jaipur, India',
    bio: 'Travel writer capturing food markets, architecture, and slow weekend getaways.',
  },
  {
    uid: 'theexplorer',
    fullName: 'Vikram Nair',
    username: 'theexplorer',
    avatarUrl: DESTINATION_COVERS.defaultMountain,
    coverUrl: DESTINATION_COVERS.defaultMountain,
    location: 'Bengaluru, India',
    bio: 'Weekend riders, misty ridge camps, and minimalist backpacking gear.',
  },
  {
    uid: 'kenji-sato',
    fullName: 'Kenji Sato',
    username: 'tokyo_after_dark',
    avatarUrl: DESTINATION_COVERS.tokyo,
    coverUrl: DESTINATION_COVERS.tokyo,
    location: 'Tokyo, Japan',
    bio: 'Neon alleyways, late-night ramen counters, and quiet shrines across Japan.',
  },
  {
    uid: 'marco-rossi',
    fullName: 'Elena & Marco',
    username: 'coastal_frames',
    avatarUrl: DESTINATION_COVERS.amalfi,
    coverUrl: DESTINATION_COVERS.amalfi,
    location: 'Positano, Italy',
    bio: 'Mediterranean cliff walks, ferry hops, and golden hour film photography.',
  },
  {
    uid: 'alpine_diaries',
    fullName: 'Maya Kapoor',
    username: 'alpine_diaries',
    avatarUrl: DESTINATION_COVERS.swiss,
    coverUrl: DESTINATION_COVERS.swiss,
    location: 'Shimla, India',
    bio: 'Chasing cedar forests, valley mists, and off-grid mountain homestays.',
  },
  {
    uid: 'desert_horizon',
    fullName: 'Zara Al Mansoor',
    username: 'desert_horizon',
    avatarUrl: DESTINATION_COVERS.dubai,
    coverUrl: DESTINATION_COVERS.dubai,
    location: 'Dubai, UAE',
    bio: 'Desert dunes, architectural skylines, and stargazing expeditions.',
  },
]

function getStorageKey(uid?: string): string {
  const safeKey = sanitizeFirestoreDocId(uid || 'guest', 'guest')
  return `${FOLLOW_STORAGE_PREFIX}${safeKey}`
}

function safeOptionalUrl(url?: string): string {
  const val = String(url || '').trim()
  if (!val || val.startsWith('data:') || val.length > BLUEPRINT_LIMITS.urlMax) return ''
  return val
}

function timestampToIsoOrUndefined(val: unknown): string | undefined {
  if (!val) return undefined
  if (typeof val === 'string') return val
  if (typeof val === 'number' && Number.isFinite(val)) return new Date(val).toISOString()
  if (typeof (val as Timestamp)?.toDate === 'function') {
    return (val as Timestamp).toDate().toISOString()
  }
  return undefined
}

function timestampToMs(val: unknown): number {
  if (!val) return 0
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (typeof val === 'string') {
    const parsed = new Date(val).getTime()
    return Number.isFinite(parsed) ? parsed : 0
  }
  if (typeof (val as Timestamp)?.toMillis === 'function') {
    return (val as Timestamp).toMillis()
  }
  return 0
}

function mapFollowDoc(
  docId: string,
  data: Record<string, any>,
  uidField: 'targetUid' | 'followerUid'
): FollowUserEntry {
  const createdIso = timestampToIsoOrUndefined(data.createdAt) || timestampToIsoOrUndefined(data.updatedAt)
  const sortMs = timestampToMs(data.updatedAt) || timestampToMs(data.createdAt)
  return {
    uid: String(data[uidField] || docId),
    fullName: String(data.fullName || 'Traveler'),
    username: String(data.username || 'traveler'),
    avatarUrl: typeof data.avatarUrl === 'string' && data.avatarUrl ? data.avatarUrl : undefined,
    location: typeof data.location === 'string' && data.location ? data.location : undefined,
    createdAt: createdIso,
    updatedAtMs: sortMs || undefined,
  }
}

function sortFollowEntriesNewestFirst(entries: FollowUserEntry[]): FollowUserEntry[] {
  return [...entries].sort((a, b) => {
    const bMs = b.updatedAtMs || (b.createdAt ? new Date(b.createdAt).getTime() : 0) || 0
    const aMs = a.updatedAtMs || (a.createdAt ? new Date(a.createdAt).getTime() : 0) || 0
    return bMs - aMs
  })
}

function readStoredFollowState(uid?: string): StoredFollowState {
  const key = getStorageKey(uid)
  try {
    const raw = localStorage.getItem(key)
    if (!raw) {
      const initial: StoredFollowState = {
        initialized: true,
        followers: [],
        following: [],
      }
      localStorage.setItem(key, JSON.stringify(initial))
      return initial
    }
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && parsed.initialized) {
      const isReal = (entry: FollowUserEntry) =>
        Boolean(entry?.uid && !isSeedTravelerUid(entry.uid) && !entry.isPublicFigure)
      return {
        initialized: true,
        followers: Array.isArray(parsed.followers) ? parsed.followers.filter(isReal) : [],
        following: Array.isArray(parsed.following) ? parsed.following.filter(isReal) : [],
      }
    }
  } catch {}
  return {
    initialized: true,
    followers: [],
    following: [],
  }
}

function writeStoredFollowState(
  uid: string | undefined,
  state: StoredFollowState,
  silent = false
) {
  try {
    localStorage.setItem(getStorageKey(uid), JSON.stringify({ ...state, initialized: true }))
  } catch {}
  if (!silent) {
    window.dispatchEvent(new Event('travelmate_follow_updated'))
  }
}

export function getStarterDiscoverTravelers(): FollowUserEntry[] {
  return []
}

export function loadLocalFollowState(uid?: string): {
  followers: FollowUserEntry[]
  following: FollowUserEntry[]
} {
  const state = readStoredFollowState(uid)
  return {
    followers: state.followers,
    following: state.following,
  }
}

const SEED_TRAVELER_UIDS = new Set(SEED_DISCOVERABLE_TRAVELERS.map((s) => s.uid))

export function isSeedTravelerUid(uid: string): boolean {
  return uid.startsWith('seed_') || uid.startsWith('pf_') || SEED_TRAVELER_UIDS.has(uid)
}

function mergeByUid(primary: FollowUserEntry[], _local: FollowUserEntry[]): FollowUserEntry[] {
  const map = new Map<string, FollowUserEntry>()
  for (const item of primary) {
    if (item.uid && !isSeedTravelerUid(item.uid) && !item.isPublicFigure) {
      map.set(item.uid, item)
    }
  }
  return sortFollowEntriesNewestFirst(Array.from(map.values()))
}

export async function fetchFollowLists(uid?: string): Promise<{
  followers: FollowUserEntry[]
  following: FollowUserEntry[]
}> {
  const local = readStoredFollowState(uid)
  try {
    await auth.authStateReady()
  } catch {}
  const fbUser = auth.currentUser
  if (
    !uid ||
    !fbUser ||
    fbUser.uid !== uid ||
    !isFirebaseAccountEligibleForFirestore(fbUser) ||
    !BLUEPRINT_LIMITS.idPattern.test(uid)
  ) {
    return { followers: local.followers, following: local.following }
  }

  const ready = await waitForFirestoreSubscriptionReady(uid)
  if (!ready) {
    return { followers: local.followers, following: local.following }
  }

  let remoteFollowing: FollowUserEntry[] | null = null
  let remoteFollowers: FollowUserEntry[] | null = null

  try {
    const followingQ = query(
      collection(db, 'users', uid, 'following'),
      where('ownerUid', '==', uid),
      limit(100)
    )
    let snap
    try {
      snap = await getDocs(followingQ)
    } catch (firstErr) {
      const code = String((firstErr as any)?.code || '').toLowerCase()
      if (code === 'permission-denied') {
        try {
          await fbUser.getIdTokenResult(true)
        } catch {}
        snap = await getDocs(followingQ)
      } else {
        throw firstErr
      }
    }
    remoteFollowing = snap.docs.map((d) => mapFollowDoc(d.id, d.data({ serverTimestamps: 'estimate' }), 'targetUid'))
  } catch (err) {
    if (!isOfflineError(err)) {
      console.warn('Unable to refresh following list:', err)
    }
  }

  try {
    const followersQ = query(
      collection(db, 'users', uid, 'followers'),
      where('targetUid', '==', uid),
      limit(100)
    )
    let snap
    try {
      snap = await getDocs(followersQ)
    } catch (firstErr) {
      const code = String((firstErr as any)?.code || '').toLowerCase()
      if (code === 'permission-denied') {
        try {
          await fbUser.getIdTokenResult(true)
        } catch {}
        snap = await getDocs(followersQ)
      } else {
        throw firstErr
      }
    }
    remoteFollowers = snap.docs.map((d) => mapFollowDoc(d.id, d.data({ serverTimestamps: 'estimate' }), 'followerUid'))
  } catch (err) {
    if (!isOfflineError(err)) {
      console.warn('Unable to refresh followers list:', err)
    }
  }

  const nextFollowing =
    remoteFollowing !== null ? mergeByUid(remoteFollowing, local.following) : local.following
  const nextFollowers =
    remoteFollowers !== null ? mergeByUid(remoteFollowers, local.followers) : local.followers

  if (remoteFollowing !== null || remoteFollowers !== null) {
    writeStoredFollowState(
      uid,
      {
        initialized: true,
        followers: nextFollowers,
        following: nextFollowing,
      },
      true
    )
  }

  return {
    followers: nextFollowers,
    following: nextFollowing,
  }
}

export function subscribeToFollowLists(
  viewerUid: string | undefined,
  onUpdate?: (state: { followers: FollowUserEntry[]; following: FollowUserEntry[] }) => void
): () => void {
  if (!viewerUid || !BLUEPRINT_LIMITS.idPattern.test(viewerUid)) {
    return () => {}
  }

  let cancelled = false
  let unsubFollowing: (() => void) | null = null
  let unsubFollowers: (() => void) | null = null
  let hasFollowingSnap = false
  let hasFollowersSnap = false
  let remoteFollowing: FollowUserEntry[] = []
  let remoteFollowers: FollowUserEntry[] = []

  const commitLatest = () => {
    if (cancelled) return
    const latestLocal = readStoredFollowState(viewerUid)
    const nextFollowing = hasFollowingSnap
      ? mergeByUid(remoteFollowing, latestLocal.following)
      : latestLocal.following
    const nextFollowers = hasFollowersSnap
      ? mergeByUid(remoteFollowers, latestLocal.followers)
      : latestLocal.followers

    writeStoredFollowState(
      viewerUid,
      {
        initialized: true,
        followers: nextFollowers,
        following: nextFollowing,
      },
      false
    )
    onUpdate?.({ followers: nextFollowers, following: nextFollowing })
  }

  void waitForFirestoreSubscriptionReady(viewerUid, () => cancelled).then((ready) => {
    if (cancelled || !ready) return

    const followingQ = query(
      collection(db, 'users', viewerUid, 'following'),
      where('ownerUid', '==', viewerUid),
      limit(100)
    )
    const followersQ = query(
      collection(db, 'users', viewerUid, 'followers'),
      where('targetUid', '==', viewerUid),
      limit(100)
    )

    unsubFollowing = onSnapshot(
      followingQ,
      (snap) => {
        hasFollowingSnap = true
        remoteFollowing = snap.docs.map((d) =>
          mapFollowDoc(d.id, d.data({ serverTimestamps: 'estimate' }), 'targetUid')
        )
        commitLatest()
      },
      (err) => {
        if (
          cancelled ||
          isOfflineError(err) ||
          !auth.currentUser ||
          auth.currentUser.uid !== viewerUid ||
          !isFirebaseAccountEligibleForFirestore(auth.currentUser)
        ) {
          return
        }
        console.warn('Following listener error:', err)
      }
    )

    unsubFollowers = onSnapshot(
      followersQ,
      (snap) => {
        hasFollowersSnap = true
        remoteFollowers = snap.docs.map((d) =>
          mapFollowDoc(d.id, d.data({ serverTimestamps: 'estimate' }), 'followerUid')
        )
        commitLatest()
      },
      (err) => {
        if (
          cancelled ||
          isOfflineError(err) ||
          !auth.currentUser ||
          auth.currentUser.uid !== viewerUid ||
          !isFirebaseAccountEligibleForFirestore(auth.currentUser)
        ) {
          return
        }
        console.warn('Followers listener error:', err)
      }
    )
  })

  return () => {
    cancelled = true
    unsubFollowing?.()
    unsubFollowers?.()
  }
}

export async function fetchOtherUserFollowLists(targetUid: string): Promise<{
  followers: FollowUserEntry[]
  following: FollowUserEntry[]
} | null> {
  if (!targetUid || isSeedTravelerUid(targetUid) || findCuratedPublicFigure(targetUid)) {
    return null
  }
  try {
    await auth.authStateReady()
  } catch {}
  const fbUser = auth.currentUser
  if (
    !fbUser ||
    !isFirebaseAccountEligibleForFirestore(fbUser) ||
    !BLUEPRINT_LIMITS.idPattern.test(targetUid)
  ) {
    return null
  }

  let followers: FollowUserEntry[] = []
  let following: FollowUserEntry[] = []

  try {
    const followersQ = query(
      collection(db, 'users', targetUid, 'followers'),
      where('targetUid', '==', targetUid),
      limit(100)
    )
    const snap = await getDocs(followersQ)
    followers = sortFollowEntriesNewestFirst(
      snap.docs.map((d) => mapFollowDoc(d.id, d.data({ serverTimestamps: 'estimate' }), 'followerUid'))
    )
  } catch (err) {
    if (!isOfflineError(err)) {
      return null
    }
  }

  try {
    const followingQ = query(
      collection(db, 'users', targetUid, 'following'),
      where('ownerUid', '==', targetUid),
      limit(100)
    )
    const snap = await getDocs(followingQ)
    following = sortFollowEntriesNewestFirst(
      snap.docs.map((d) => mapFollowDoc(d.id, d.data({ serverTimestamps: 'estimate' }), 'targetUid'))
    )
  } catch (err) {
    if (!isOfflineError(err)) {
      return null
    }
  }

  return { followers, following }
}

export function subscribeToOtherUserFollowLists(
  targetUid: string | undefined,
  viewerUid: string | undefined,
  onUpdate: (connections: { followers: FollowUserEntry[]; following: FollowUserEntry[] }) => void
): () => void {
  if (
    !targetUid ||
    !viewerUid ||
    isSeedTravelerUid(targetUid) ||
    findCuratedPublicFigure(targetUid) ||
    !BLUEPRINT_LIMITS.idPattern.test(targetUid)
  ) {
    return () => {}
  }

  let cancelled = false
  let unsubFollowing: (() => void) | null = null
  let unsubFollowers: (() => void) | null = null
  let latestFollowers: FollowUserEntry[] = []
  let latestFollowing: FollowUserEntry[] = []

  const emit = () => {
    if (!cancelled) {
      onUpdate({
        followers: sortFollowEntriesNewestFirst(latestFollowers),
        following: sortFollowEntriesNewestFirst(latestFollowing),
      })
    }
  }

  void waitForFirestoreSubscriptionReady(viewerUid, () => cancelled).then((ready) => {
    if (cancelled || !ready) return

    const followersQ = query(
      collection(db, 'users', targetUid, 'followers'),
      where('targetUid', '==', targetUid),
      limit(100)
    )
    const followingQ = query(
      collection(db, 'users', targetUid, 'following'),
      where('ownerUid', '==', targetUid),
      limit(100)
    )

    unsubFollowers = onSnapshot(
      followersQ,
      (snap) => {
        latestFollowers = snap.docs.map((d) =>
          mapFollowDoc(d.id, d.data({ serverTimestamps: 'estimate' }), 'followerUid')
        )
        emit()
      },
      () => {}
    )

    unsubFollowing = onSnapshot(
      followingQ,
      (snap) => {
        latestFollowing = snap.docs.map((d) =>
          mapFollowDoc(d.id, d.data({ serverTimestamps: 'estimate' }), 'targetUid')
        )
        emit()
      },
      () => {}
    )
  })

  return () => {
    cancelled = true
    unsubFollowing?.()
    unsubFollowers?.()
  }
}

export async function followUser(
  target: FollowUserEntry,
  currentUser: {
    uid?: string
    fullName: string
    username: string
    avatarUrl?: string
    location?: string
  }
): Promise<FollowUserEntry[]> {
  const cleanTargetUid = sanitizeFirestoreDocId(target.uid, target.uid)
  const cleanHandle = target.username ? sanitizeUsername(target.username, cleanTargetUid) : ''
  const nowIso = new Date().toISOString()
  const cleanEntry: FollowUserEntry = {
    uid: cleanTargetUid,
    fullName: target.fullName.trim().slice(0, BLUEPRINT_LIMITS.fullNameMax) || 'Traveler',
    username: sanitizeUsername(target.username || target.fullName, cleanTargetUid),
    avatarUrl: safeOptionalUrl(target.avatarUrl) || undefined,
    location: target.location
      ? target.location.trim().slice(0, BLUEPRINT_LIMITS.locationMax)
      : undefined,
    bio: target.bio ? target.bio.trim().slice(0, 280) : undefined,
    coverUrl: safeOptionalUrl(target.coverUrl) || undefined,
    createdAt: nowIso,
    updatedAtMs: Date.now(),
  }

  const fbUser = auth.currentUser
  const isRealTarget =
    fbUser &&
    !isSeedTravelerUid(cleanTargetUid) &&
    !target.isPublicFigure &&
    cleanTargetUid !== fbUser.uid

  if (isRealTarget && !isFirebaseAccountEligibleForFirestore(fbUser)) {
    throw new Error('Please sign in with a TravelMate account to follow other travelers.')
  }

  const previousState = readStoredFollowState(currentUser.uid || fbUser?.uid)
  const nextFollowing = [
    cleanEntry,
    ...previousState.following.filter(
      (x) =>
        x.uid !== cleanTargetUid &&
        (!cleanHandle || sanitizeUsername(x.username, x.uid) !== cleanHandle)
    ),
  ]
  writeStoredFollowState(currentUser.uid || fbUser?.uid, {
    ...previousState,
    following: nextFollowing,
  })

  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    !isSeedTravelerUid(cleanTargetUid) &&
    !target.isPublicFigure &&
    cleanTargetUid !== fbUser.uid &&
    BLUEPRINT_LIMITS.idPattern.test(fbUser.uid) &&
    BLUEPRINT_LIMITS.idPattern.test(cleanTargetUid)
  ) {
    try {
      await ensureUserFirestoreDocs(fbUser)
      await waitForUserSync(fbUser.uid)

      let viewerFullName = currentUser.fullName.trim()
      let viewerUsername = currentUser.username.trim().replace(/^@+/, '')
      let viewerAvatar = currentUser.avatarUrl || fbUser.photoURL || ''
      let viewerLocation = currentUser.location || ''

      if (!viewerFullName || viewerFullName === 'Traveler' || !viewerUsername || viewerUsername === 'traveler') {
        const { profile } = await loadUserProfile({
          id: fbUser.uid,
          email: fbUser.email || undefined,
          user_metadata: {
            full_name: fbUser.displayName || undefined,
            avatar_url: fbUser.photoURL || undefined,
          },
        }).catch(() => ({ profile: null as any }))
        if (profile) {
          if (!viewerFullName || viewerFullName === 'Traveler') {
            viewerFullName = profile.full_name || viewerFullName
          }
          if (!viewerUsername || viewerUsername === 'traveler') {
            viewerUsername = (profile.username || viewerUsername).replace(/^@+/, '')
          }
          if (!viewerAvatar) viewerAvatar = profile.avatar_url || ''
          if (!viewerLocation) viewerLocation = profile.location || ''
        }
      }

      const resolvedViewerName =
        viewerFullName.slice(0, BLUEPRINT_LIMITS.fullNameMax) || fbUser.displayName || 'Traveler'
      const resolvedViewerUsername = sanitizeUsername(
        viewerUsername || resolvedViewerName,
        fbUser.uid
      )
      const resolvedViewerAvatar = safeOptionalUrl(viewerAvatar)
      const resolvedViewerLocation = viewerLocation.trim().slice(0, BLUEPRINT_LIMITS.locationMax)

      const followingRef = doc(db, 'users', fbUser.uid, 'following', cleanTargetUid)
      const followerRef = doc(db, 'users', cleanTargetUid, 'followers', fbUser.uid)

      const [followingSnap, followerSnap] = await Promise.all([
        getDocPreferServer(followingRef),
        getDocPreferServer(followerRef),
      ])

      const batch = writeBatch(db)
      if (followingSnap?.exists()) {
        batch.update(followingRef, {
          fullName: cleanEntry.fullName,
          username: cleanEntry.username,
          avatarUrl: cleanEntry.avatarUrl || '',
          location: cleanEntry.location || '',
          updatedAt: serverTimestamp(),
        })
      } else {
        batch.set(followingRef, {
          targetUid: cleanTargetUid,
          ownerUid: fbUser.uid,
          fullName: cleanEntry.fullName,
          username: cleanEntry.username,
          avatarUrl: cleanEntry.avatarUrl || '',
          location: cleanEntry.location || '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      }

      if (followerSnap?.exists()) {
        batch.update(followerRef, {
          fullName: resolvedViewerName,
          username: resolvedViewerUsername,
          avatarUrl: resolvedViewerAvatar,
          location: resolvedViewerLocation,
          updatedAt: serverTimestamp(),
        })
      } else {
        batch.set(followerRef, {
          followerUid: fbUser.uid,
          targetUid: cleanTargetUid,
          fullName: resolvedViewerName,
          username: resolvedViewerUsername,
          avatarUrl: resolvedViewerAvatar,
          location: resolvedViewerLocation,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      }

      await batch.commit()
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('travelmate_follow_updated'))
      }
    } catch (err) {
      if (!isOfflineError(err)) {
        writeStoredFollowState(currentUser.uid || fbUser?.uid, previousState)
        handleFirestoreError(err, OperationType.WRITE, `users/${fbUser.uid}/following/${cleanTargetUid}`)
      }
    }
  }

  return nextFollowing
}

export async function unfollowUser(targetUid: string, ownerUid?: string): Promise<FollowUserEntry[]> {
  const cleanTargetUid = sanitizeFirestoreDocId(targetUid, targetUid)
  const seedMatch = findSeedTraveler(targetUid)
  const seedHandle = seedMatch ? sanitizeUsername(seedMatch.username, seedMatch.uid) : ''
  const state = readStoredFollowState(ownerUid)
  const nextFollowing = state.following.filter(
    (x) =>
      x.uid !== cleanTargetUid &&
      x.uid !== targetUid &&
      (!seedHandle || sanitizeUsername(x.username, x.uid) !== seedHandle)
  )
  writeStoredFollowState(ownerUid, {
    ...state,
    following: nextFollowing,
  })

  const fbUser = auth.currentUser
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    !isSeedTravelerUid(cleanTargetUid) &&
    cleanTargetUid !== fbUser.uid &&
    BLUEPRINT_LIMITS.idPattern.test(fbUser.uid) &&
    BLUEPRINT_LIMITS.idPattern.test(cleanTargetUid)
  ) {
    try {
      const batch = writeBatch(db)
      batch.delete(doc(db, 'users', fbUser.uid, 'following', cleanTargetUid))
      batch.delete(doc(db, 'users', cleanTargetUid, 'followers', fbUser.uid))
      await batch.commit()
    } catch (err) {
      if (!isOfflineError(err)) {
        handleFirestoreError(err, OperationType.DELETE, `users/${fbUser.uid}/following/${cleanTargetUid}`)
      }
    }
  }

  return nextFollowing
}

export async function removeFollower(followerUid: string, ownerUid?: string): Promise<FollowUserEntry[]> {
  const cleanFollowerUid = sanitizeFirestoreDocId(followerUid, followerUid)
  const state = readStoredFollowState(ownerUid)
  const nextFollowers = state.followers.filter((x) => x.uid !== cleanFollowerUid)
  writeStoredFollowState(ownerUid, {
    ...state,
    followers: nextFollowers,
  })

  const fbUser = auth.currentUser
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    !isSeedTravelerUid(cleanFollowerUid) &&
    cleanFollowerUid !== fbUser.uid &&
    BLUEPRINT_LIMITS.idPattern.test(fbUser.uid) &&
    BLUEPRINT_LIMITS.idPattern.test(cleanFollowerUid)
  ) {
    try {
      await deleteDoc(doc(db, 'users', fbUser.uid, 'followers', cleanFollowerUid))
    } catch (err) {
      if (!isOfflineError(err)) {
        handleFirestoreError(err, OperationType.DELETE, `users/${fbUser.uid}/followers/${cleanFollowerUid}`)
      }
    }
  }

  return nextFollowers
}

const SEED_HANDLE_ALIASES: Record<string, string> = {
  seed_friend_priya: 'priya_wanders',
  'story-ladakh': 'priya_wanders',
  priya_wanders: 'priya_wanders',
  seed_friend_aarav: 'aarav_trails',
  'aarav-mehta': 'aarav_trails',
  aarav_trails: 'aarav_trails',
  seed_friend_rohan: 'sunsets_south',
  'story-goa': 'sunsets_south',
  sunsets_south: 'sunsets_south',
  seed_clara_noah: 'alpine_frames',
  'story-swiss': 'alpine_frames',
  alpine_frames: 'alpine_frames',
  'ananya-sharma': 'ananya_writes',
  ananya_writes: 'ananya_writes',
  theexplorer: 'theexplorer',
  'vikram.trails': 'theexplorer',
  'story-kedarnath': 'theexplorer',
  'kenji-sato': 'tokyo_after_dark',
  seed_kenji_sato: 'tokyo_after_dark',
  'story-tokyo': 'tokyo_after_dark',
  'kenji.sato': 'tokyo_after_dark',
  tokyo_after_dark: 'tokyo_after_dark',
  'marco-rossi': 'coastal_frames',
  coastal_frames: 'coastal_frames',
  alpine_diaries: 'alpine_diaries',
  desert_horizon: 'desert_horizon',
  'zara.desert': 'desert_horizon',
  'story-dubai': 'desert_horizon',
}

export function normalizeCircleHandle(rawHandleOrId?: string): string {
  const clean = String(rawHandleOrId || '')
    .replace(/^@+/, '')
    .trim()
    .toLowerCase()
  if (!clean) return ''
  return SEED_HANDLE_ALIASES[clean] || clean
}

export function isAuthorFollowedOrFriend(
  author: { uid?: string; username?: string; groupId?: string },
  friends: Array<{ uid?: string; username?: string }>,
  following: FollowUserEntry[]
): boolean {
  const uid = String(author.uid || '').trim()
  const groupId = String(author.groupId || '').trim()
  const targetHandles = new Set(
    [
      normalizeCircleHandle(author.username),
      normalizeCircleHandle(uid),
      normalizeCircleHandle(groupId),
    ].filter(Boolean)
  )

  const checkEntry = (entry: { uid?: string; username?: string }) => {
    const eUid = String(entry.uid || '').trim()
    if (uid && eUid && uid === eUid) return true
    const eHandle = normalizeCircleHandle(entry.username)
    const eUidAlias = normalizeCircleHandle(eUid)
    if (eHandle && targetHandles.has(eHandle)) return true
    if (eUidAlias && targetHandles.has(eUidAlias)) return true
    return false
  }

  return friends.some(checkEntry) || following.some(checkEntry)
}

export function findSeedTraveler(userIdOrHandle: string): FollowUserEntry | null {
  const raw = decodeURIComponent(String(userIdOrHandle || '')).trim()
  if (!raw) return null
  const lower = raw.replace(/^@/, '').toLowerCase()
  const mappedHandle = SEED_HANDLE_ALIASES[lower] || SEED_HANDLE_ALIASES[raw] || lower
  return (
    SEED_DISCOVERABLE_TRAVELERS.find(
      (t) =>
        t.uid.toLowerCase() === raw.toLowerCase() ||
        t.username.replace(/^@/, '').toLowerCase() === mappedHandle
    ) || null
  )
}

export function isFollowingEntry(
  following: FollowUserEntry[],
  target: { uid?: string; username?: string }
): boolean {
  const uid = String(target.uid || '').trim()
  const cleanHandle = String(target.username || '')
    .replace(/^@/, '')
    .trim()
    .toLowerCase()
  const aliasHandle = SEED_HANDLE_ALIASES[cleanHandle] || SEED_HANDLE_ALIASES[uid] || cleanHandle

  return following.some((item) => {
    if (uid && item.uid === uid) return true
    const itemHandle = item.username.replace(/^@/, '').trim().toLowerCase()
    const itemAlias = SEED_HANDLE_ALIASES[itemHandle] || SEED_HANDLE_ALIASES[item.uid] || itemHandle
    return Boolean(aliasHandle && itemAlias === aliasHandle)
  })
}

export async function resolveOtherUserProfile(
  userIdOrHandle: string,
  hint?: Partial<FollowUserEntry>
): Promise<FollowUserEntry> {
  const decoded = decodeURIComponent(String(userIdOrHandle || '')).trim()
  const seed = findSeedTraveler(decoded) || (hint?.username ? findSeedTraveler(hint.username) : null)
  const publicFig =
    findCuratedPublicFigure(decoded) ||
    (hint?.username ? findCuratedPublicFigure(hint.username) : null)

  let dirEntry: Partial<FollowUserEntry> | null = null
  const candidateId = sanitizeFirestoreDocId(decoded, decoded)

  try {
    await auth.authStateReady()
  } catch {}
  const fbUser = auth.currentUser

  if (
    candidateId &&
    !isSeedTravelerUid(candidateId) &&
    !publicFig &&
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(candidateId)
  ) {
    try {
      const snap = await getDoc(doc(db, 'travelerDirectory', candidateId))
      if (snap.exists()) {
        const d = snap.data()
        const resolvedUid = String(d.uid || snap.id)
        const dirAvatar = sanitizeProfileImageForDisplay(typeof d.avatarUrl === 'string' ? d.avatarUrl : '')
        const dirCover = sanitizeProfileImageForDisplay(typeof d.coverUrl === 'string' ? d.coverUrl : '')
        const media = !dirAvatar || !dirCover ? await fetchProfileMedia(resolvedUid) : { avatarData: '', coverData: '' }
        dirEntry = {
          uid: resolvedUid,
          fullName: String(d.fullName || ''),
          username: String(d.username || ''),
          avatarUrl: dirAvatar || media.avatarData || '',
          coverUrl: dirCover || media.coverData || '',
          location: typeof d.location === 'string' && d.location ? d.location : undefined,
        }
      } else {
        const cleanLower = decoded.replace(/^@+/, '').toLowerCase()
        if (cleanLower) {
          const dirSnap = await getDocs(
            query(collection(db, 'travelerDirectory'), where('isDiscoverable', '==', true), limit(200))
          )
          const matchedDoc = dirSnap.docs.find((docSnap) => {
            const d = docSnap.data()
            return String(d.usernameLower || d.username || '').toLowerCase() === cleanLower
          })
          if (matchedDoc) {
            const d = matchedDoc.data()
            const resolvedUid = String(d.uid || matchedDoc.id)
            const dirAvatar = sanitizeProfileImageForDisplay(typeof d.avatarUrl === 'string' ? d.avatarUrl : '')
            const dirCover = sanitizeProfileImageForDisplay(typeof d.coverUrl === 'string' ? d.coverUrl : '')
            const media = !dirAvatar || !dirCover ? await fetchProfileMedia(resolvedUid) : { avatarData: '', coverData: '' }
            dirEntry = {
              uid: resolvedUid,
              fullName: String(d.fullName || ''),
              username: String(d.username || ''),
              avatarUrl: dirAvatar || media.avatarData || '',
              coverUrl: dirCover || media.coverData || '',
              location: typeof d.location === 'string' && d.location ? d.location : undefined,
            }
          }
        }
      }
    } catch (err) {
      if (!isOfflineError(err)) {
        // Skip directory failure and use hint/fallback
      }
    }
  }

  const uid = dirEntry?.uid || publicFig?.uid || seed?.uid || hint?.uid || decoded || 'traveler'
  const fullName =
    dirEntry?.fullName ||
    publicFig?.fullName ||
    hint?.fullName ||
    seed?.fullName ||
    decoded.replace(/^@/, '').replace(/[-_]+/g, ' ').trim() ||
    'Traveler'
  const username = sanitizeUsername(
    dirEntry?.username || publicFig?.username || hint?.username || seed?.username || fullName,
    uid
  )

  // Real TravelMate accounts show ONLY the profile picture & cover photo set by that user.
  // Empty string instructs the UI to display the clean default avatar / default cover photo.
  if (dirEntry) {
    return {
      uid,
      fullName,
      username,
      avatarUrl: dirEntry.avatarUrl || '',
      coverUrl: dirEntry.coverUrl || '',
      location: dirEntry.location || '',
      bio: hint?.bio || '',
      isVerified: false,
      isPublicFigure: false,
    }
  }

  return {
    uid,
    fullName,
    username,
    avatarUrl: sanitizeProfileImageForDisplay(publicFig?.avatarUrl || seed?.avatarUrl || hint?.avatarUrl || ''),
    coverUrl: sanitizeProfileImageForDisplay(publicFig?.coverUrl || seed?.coverUrl || hint?.coverUrl || ''),
    location:
      publicFig?.location ||
      hint?.location ||
      seed?.location ||
      'Exploring the world',
    bio:
      publicFig?.bio ||
      hint?.bio ||
      seed?.bio ||
      '',
    isVerified: Boolean(publicFig?.isVerified || hint?.isVerified),
    isPublicFigure: Boolean(publicFig?.isPublicFigure || hint?.isPublicFigure),
    category: publicFig?.category || hint?.category,
    followersLabel: publicFig?.followersLabel || hint?.followersLabel,
  }
}

export function getOtherUserConnections(
  target: FollowUserEntry,
  viewerEntry?: FollowUserEntry | null,
  viewerIsFollowing = false,
  remoteConnections?: { followers: FollowUserEntry[]; following: FollowUserEntry[] } | null
): { followers: FollowUserEntry[]; following: FollowUserEntry[] } {
  if (remoteConnections) {
    const followers = [...remoteConnections.followers]
    if (viewerIsFollowing && viewerEntry && viewerEntry.uid !== target.uid) {
      return {
        followers: [viewerEntry, ...followers.filter((f) => f.uid !== viewerEntry.uid)],
        following: remoteConnections.following,
      }
    }
    return {
      followers: viewerEntry
        ? followers.filter((f) => f.uid !== viewerEntry.uid)
        : followers,
      following: remoteConnections.following,
    }
  }

  // Only curated public figures or built-in seed explorers show starter seed connections
  if (!isSeedTravelerUid(target.uid) && !target.isPublicFigure) {
    if (viewerIsFollowing && viewerEntry && viewerEntry.uid !== target.uid) {
      return { followers: [viewerEntry], following: [] }
    }
    return { followers: [], following: [] }
  }

  const targetHandle = target.username.replace(/^@/, '').toLowerCase()
  const pool = SEED_DISCOVERABLE_TRAVELERS.filter(
    (t) =>
      t.uid !== target.uid &&
      t.username.replace(/^@/, '').toLowerCase() !== targetHandle
  )

  let seedHash = 0
  for (let i = 0; i < target.uid.length; i++) {
    seedHash = (seedHash * 31 + target.uid.charCodeAt(i)) % 997
  }

  const followers: FollowUserEntry[] = []
  const following: FollowUserEntry[] = []

  if (pool.length > 0) {
    const startA = seedHash % pool.length
    const startB = (seedHash + 3) % pool.length
    for (let i = 0; i < Math.min(5, pool.length); i++) {
      followers.push(pool[(startA + i) % pool.length])
    }
    for (let i = 0; i < Math.min(4, pool.length); i++) {
      following.push(pool[(startB + i) % pool.length])
    }
  }

  if (viewerIsFollowing && viewerEntry && viewerEntry.uid !== target.uid) {
    return {
      followers: [viewerEntry, ...followers.filter((f) => f.uid !== viewerEntry.uid)],
      following,
    }
  }

  return { followers, following }
}
