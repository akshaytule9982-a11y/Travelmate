import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore'
import { DESTINATION_COVERS, resolveTripCoverImage } from './destinationCovers'
import {
  BLUEPRINT_LIMITS,
  OperationType,
  auth,
  db,
  handleFirestoreError,
  waitForFirestoreSubscriptionReady,
} from './firebase'
import { getAccurateTripDistanceKm } from './geoDistance'
import { sanitizeFirestoreDocId, type TravelerBuddyAccount } from './tripBuddies'
import {
  ensureUserFirestoreDocs,
  isFirebaseAccountEligibleForFirestore,
  isOfflineError,
  sanitizeUsername,
  waitForUserSync,
} from './userSync'
import type { AudiencePreset, FeedComment, MusicTrackInfo } from './createStore'

export interface TravelMateFriend {
  uid: string
  fullName: string
  username: string
  avatarUrl?: string
  location?: string
  source?: 'friends_list' | 'trip_buddy'
}

export interface MediaSlide {
  type: 'image' | 'video'
  url: string
  poster?: string
}

export interface SharedCompletedTripPost {
  id: string
  tripId: string
  authorId: string
  authorName: string
  authorHandle: string
  authorAvatar?: string
  title: string
  destination: string
  country: string
  routeSummary: string
  flag: string
  daysCount: number
  distanceKm: number
  budgetInr: number
  caption: string
  photos: string[]
  hashtags: string[]
  music?: MusicTrackInfo
  audience: 'Public' | 'Friends'
  allowComments?: boolean
  likesCount: number
  likedByMe?: boolean
  bookmarked?: boolean
  comments: FeedComment[]
  createdAt: string
  isUserCreated?: boolean
}

export interface FirestoreSharedFeedDoc {
  id: string
  itemType: 'post' | 'reel' | 'completed_trip'
  postKind?: 'photo' | 'blog'
  authorUid: string
  authorName: string
  authorUsername: string
  authorAvatarUrl?: string
  audience: 'Public' | 'Friends'
  allowedFriendUids: string[]
  title?: string
  location: string
  caption: string
  hashtags: string[]
  taggedHandles?: string[]
  mediaUrls: string[]
  mediaTypes?: Array<'image' | 'video'>
  previewData?: string
  music?: MusicTrackInfo
  tripId?: string
  tripRoute?: string
  tripDays?: number
  tripDistanceKm?: number
  tripBudgetInr?: number
  tripFlag?: string
  likesCount: number
  allowComments: boolean
  createdAt: string
}

const LOCAL_FRIENDS_KEY = 'travelmate_friends_list_v2'
const SHARED_COMPLETED_TRIPS_KEY = 'travelmate_shared_completed_trips_v1'
const SHARED_FEED_INTERACTIONS_KEY = 'travelmate_shared_feed_interactions_v1'

function getScopedFeedKey(baseKey: string, explicitUid?: string): string {
  const activeUid =
    (explicitUid && explicitUid !== 'guest' ? explicitUid : auth.currentUser?.uid) || 'guest'
  return activeUid !== 'guest' ? `${baseKey}_${activeUid}` : baseKey
}

const DEFAULT_LOCAL_FRIENDS: TravelMateFriend[] = [
  {
    uid: 'seed_friend_priya',
    fullName: 'Priya Kapoor',
    username: 'priya_wanders',
    avatarUrl: DESTINATION_COVERS.ladakh,
    location: 'Manali, India',
    source: 'friends_list',
  },
  {
    uid: 'seed_friend_aarav',
    fullName: 'Aarav Mehta',
    username: 'aarav_trails',
    avatarUrl: DESTINATION_COVERS.kedarnath,
    location: 'Pune, India',
    source: 'friends_list',
  },
  {
    uid: 'seed_friend_rohan',
    fullName: 'Rohan Desai',
    username: 'sunsets_south',
    avatarUrl: DESTINATION_COVERS.goa,
    location: 'Goa, India',
    source: 'friends_list',
  },
]

const SEED_SHARED_COMPLETED_TRIPS: SharedCompletedTripPost[] = [
  {
    id: 'shared_trip_priya_spiti',
    tripId: 'ladakh',
    authorId: 'seed_friend_priya',
    authorName: 'Priya Kapoor',
    authorHandle: '@priya_wanders',
    authorAvatar: DESTINATION_COVERS.ladakh,
    title: 'Ladakh High Pass Odyssey',
    destination: 'Leh, Ladakh',
    country: 'India',
    routeSummary: 'Manali → Rohtang → Leh → Khardung La → Pangong',
    flag: '🇮🇳',
    daysCount: 7,
    distanceKm: 760,
    budgetInr: 38000,
    caption:
      'Finished our 7-day Himalayan loop! High mountain passes, crystal reflections over Pangong Tso, and hot butter tea at every roadside stop.',
    photos: [
      DESTINATION_COVERS.ladakh,
      DESTINATION_COVERS.defaultMountain,
      DESTINATION_COVERS.kedarnath,
    ],
    hashtags: ['#Ladakh', '#PangongTso', '#Himalayas'],
    music: {
      id: 'cur-bansuri',
      soundscapeId: 'himalayan-bansuri',
      title: 'Himalayan Bansuri',
      artist: 'TravelMate Score',
      duration: '0:30',
      durationMs: 30000,
      source: 'Built-in Theme',
    },
    audience: 'Friends',
    likesCount: 94,
    likedByMe: false,
    bookmarked: false,
    comments: [
      {
        id: 'stc-1',
        authorName: 'Aarav Mehta',
        authorHandle: '@aarav_trails',
        authorAvatar: DESTINATION_COVERS.kedarnath,
        text: 'Best friends road trip of the year!',
        likesCount: 12,
        likedByMe: false,
        createdAt: new Date(Date.now() - 25 * 60_000).toISOString(),
      },
    ],
    createdAt: new Date(Date.now() - 35 * 60_000).toISOString(),
  },
  {
    id: 'shared_trip_clara_swiss',
    tripId: 'swiss',
    authorId: 'seed_clara_noah',
    authorName: 'Clara & Noah',
    authorHandle: '@alpine_frames',
    authorAvatar: DESTINATION_COVERS.swiss,
    title: 'Swiss Alps: Zermatt & Lauterbrunnen',
    destination: 'Lauterbrunnen, Switzerland',
    country: 'Switzerland',
    routeSummary: 'Zurich HB → Lauterbrunnen → Zermatt',
    flag: '🇨🇭',
    daysCount: 7,
    distanceKm: 6940,
    budgetInr: 430000,
    caption:
      'Wrapped up seven unforgettable days gliding past emerald valleys, glacier ridges, and 72 waterfall cliffs across Switzerland.',
    photos: [
      DESTINATION_COVERS.swiss,
      DESTINATION_COVERS.defaultMountain,
      DESTINATION_COVERS.amalfi,
    ],
    hashtags: ['#SwissAlps', '#RailTravel', '#Lauterbrunnen'],
    music: {
      id: 'cur-paris',
      soundscapeId: 'parisian-waltz',
      title: 'Montmartre Morning',
      artist: 'TravelMate Score',
      duration: '0:30',
      durationMs: 30000,
      source: 'Built-in Theme',
    },
    audience: 'Public',
    likesCount: 418,
    likedByMe: false,
    bookmarked: false,
    comments: [
      {
        id: 'stc-2',
        authorName: 'Rohan Desai',
        authorHandle: '@sunsets_south',
        authorAvatar: DESTINATION_COVERS.goa,
        text: 'The glacier ridge train segment looks surreal!',
        likesCount: 21,
        likedByMe: false,
        createdAt: new Date(Date.now() - 50 * 60_000).toISOString(),
      },
    ],
    createdAt: new Date(Date.now() - 75 * 60_000).toISOString(),
  },
  {
    id: 'shared_trip_rohan_goa',
    tripId: 'goa',
    authorId: 'seed_friend_rohan',
    authorName: 'Rohan Desai',
    authorHandle: '@sunsets_south',
    authorAvatar: DESTINATION_COVERS.goa,
    title: 'Goa Coastal Monsoon Trail',
    destination: 'Palolem & Panaji, Goa',
    country: 'India',
    routeSummary: 'Pune → Belgaum → Panaji → Palolem',
    flag: '🇮🇳',
    daysCount: 4,
    distanceKm: 560,
    budgetInr: 16500,
    caption:
      'Four days of Konkan drives, pastel Portuguese lanes in Fontainhas, quiet kayaking coves in South Goa, and golden sunsets.',
    photos: [
      DESTINATION_COVERS.goa,
      DESTINATION_COVERS.amalfi,
    ],
    hashtags: ['#Goa', '#KonkanCoast', '#Palolem'],
    music: {
      id: 'cur-spanish',
      soundscapeId: 'spanish-coast',
      title: 'Andalusian Sunset',
      artist: 'TravelMate Score',
      duration: '0:30',
      durationMs: 30000,
      source: 'Built-in Theme',
    },
    audience: 'Friends',
    likesCount: 162,
    likedByMe: false,
    bookmarked: false,
    comments: [],
    createdAt: new Date(Date.now() - 2.4 * 3600_000).toISOString(),
  },
  {
    id: 'shared_trip_kenji_tokyo',
    tripId: 'tokyo',
    authorId: 'seed_kenji_sato',
    authorName: 'Kenji Sato',
    authorHandle: '@tokyo_after_dark',
    authorAvatar: DESTINATION_COVERS.tokyo,
    title: 'Autumn in Japan: Tokyo & Kyoto',
    destination: 'Tokyo, Mount Fuji & Kyoto',
    country: 'Japan',
    routeSummary: 'Tokyo → Mt Fuji → Kyoto → Osaka',
    flag: '🇯🇵',
    daysCount: 8,
    distanceKm: 6430,
    budgetInr: 210000,
    caption:
      'Eight crisp autumn days riding the Shinkansen from neon-lit Shinjuku to maple-lined Kyoto temples and Osaka street food alleys.',
    photos: [
      DESTINATION_COVERS.tokyo,
      DESTINATION_COVERS.dubai,
    ],
    hashtags: ['#Japan', '#Kyoto', '#Tokyo'],
    music: {
      id: 'cur-tokyo',
      soundscapeId: 'tokyo-lofi',
      title: 'Tokyo Neon Rain',
      artist: 'TravelMate Score',
      duration: '0:30',
      durationMs: 30000,
      source: 'Built-in Theme',
    },
    audience: 'Public',
    likesCount: 305,
    likedByMe: false,
    bookmarked: false,
    comments: [],
    createdAt: new Date(Date.now() - 4.5 * 3600_000).toISOString(),
  },
]

function safeHttpUrl(url?: string): string {
  const val = String(url || '').trim()
  if (!val || val.startsWith('data:') || val.length > BLUEPRINT_LIMITS.urlMax) return ''
  return val
}

function timestampToIso(val: unknown): string {
  if (!val) return new Date().toISOString()
  if (typeof val === 'string') return val
  if (typeof (val as Timestamp)?.toDate === 'function') {
    return (val as Timestamp).toDate().toISOString()
  }
  return new Date().toISOString()
}

export function normalizeAudience(aud?: AudiencePreset | string): 'Public' | 'Friends' | 'Private' {
  if (aud === 'Private') return 'Private'
  if (aud === 'Friends' || aud === 'Followers') return 'Friends'
  return 'Public'
}

export function loadLocalFriendsList(viewerUid?: string): TravelMateFriend[] {
  try {
    const raw = localStorage.getItem(getScopedFeedKey(LOCAL_FRIENDS_KEY, viewerUid))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter(
          (f: any) =>
            f &&
            typeof f.uid === 'string' &&
            f.uid &&
            !f.uid.startsWith('seed_') &&
            !f.uid.startsWith('pf_')
        )
      : []
  } catch {
    return []
  }
}

function saveLocalFriendsList(friends: TravelMateFriend[], viewerUid?: string): void {
  try {
    localStorage.setItem(getScopedFeedKey(LOCAL_FRIENDS_KEY, viewerUid), JSON.stringify(friends))
  } catch {}
  window.dispatchEvent(new Event('travelmate_friends_updated'))
}

export async function fetchFriendsList(viewerUid?: string): Promise<TravelMateFriend[]> {
  const map = new Map<string, TravelMateFriend>()
  for (const f of loadLocalFriendsList(viewerUid)) {
    map.set(f.uid, f)
  }

  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser) || !viewerUid || fbUser.uid !== viewerUid) {
    return Array.from(map.values())
  }

  const ready = await waitForFirestoreSubscriptionReady(viewerUid)
  if (!ready) {
    return Array.from(map.values())
  }

  try {
    const friendsQ = query(
      collection(db, 'users', viewerUid, 'friends'),
      where('ownerUid', '==', viewerUid),
      limit(50)
    )
    let snap
    try {
      snap = await getDocs(friendsQ)
    } catch (firstErr) {
      const code = String((firstErr as any)?.code || '').toLowerCase()
      if (code === 'permission-denied') {
        try {
          await fbUser.getIdTokenResult(true)
        } catch {}
        snap = await getDocs(friendsQ)
      } else {
        throw firstErr
      }
    }
    snap.docs.forEach((d) => {
      const data = d.data()
      const uid = String(data.friendUid || d.id)
      if (!uid || uid === viewerUid) return
      map.set(uid, {
        uid,
        fullName: String(data.fullName || 'Traveler'),
        username: String(data.username || 'traveler'),
        avatarUrl: typeof data.avatarUrl === 'string' && data.avatarUrl ? data.avatarUrl : undefined,
        location: typeof data.location === 'string' && data.location ? data.location : undefined,
        source: 'friends_list',
      })
    })
  } catch (err) {
    if (!isOfflineError(err)) {
      console.warn('Unable to refresh friends list:', err)
    }
  }

  // Also merge accepted trip buddies as friends automatically
  try {
    const sentAcceptedQ = query(
      collection(db, 'tripInvites'),
      where('senderUid', '==', viewerUid),
      limit(40)
    )
    const recvAcceptedQ = query(
      collection(db, 'tripInvites'),
      where('recipientUid', '==', viewerUid),
      limit(40)
    )
    const [sentSnap, recvSnap] = await Promise.all([getDocs(sentAcceptedQ), getDocs(recvAcceptedQ)])
    sentSnap.docs.forEach((d) => {
      const inv = d.data()
      if (inv.status !== 'accepted' || !inv.recipientUid) return
      const uid = String(inv.recipientUid)
      if (!map.has(uid) && uid !== viewerUid) {
        map.set(uid, {
          uid,
          fullName: String(inv.recipientName || 'Traveler'),
          username: String(inv.recipientUsername || 'traveler'),
          avatarUrl: inv.recipientAvatarUrl ? String(inv.recipientAvatarUrl) : undefined,
          source: 'trip_buddy',
        })
      }
    })
    recvSnap.docs.forEach((d) => {
      const inv = d.data()
      if (inv.status !== 'accepted' || !inv.senderUid) return
      const uid = String(inv.senderUid)
      if (!map.has(uid) && uid !== viewerUid) {
        map.set(uid, {
          uid,
          fullName: String(inv.senderName || 'Traveler'),
          username: String(inv.senderUsername || 'traveler'),
          avatarUrl: inv.senderAvatarUrl ? String(inv.senderAvatarUrl) : undefined,
          source: 'trip_buddy',
        })
      }
    })
  } catch {
    // Non-fatal if trip invites haven't synced yet
  }

  return Array.from(map.values())
}

export async function addFriendToList(account: TravelerBuddyAccount): Promise<TravelMateFriend[]> {
  const cleanFriend: TravelMateFriend = {
    uid: sanitizeFirestoreDocId(account.uid, account.uid),
    fullName: account.fullName.trim().slice(0, BLUEPRINT_LIMITS.fullNameMax) || 'Traveler',
    username: sanitizeUsername(account.username || account.fullName, account.uid),
    avatarUrl: safeHttpUrl(account.avatarUrl) || undefined,
    location: account.location ? account.location.trim().slice(0, BLUEPRINT_LIMITS.locationMax) : undefined,
    source: 'friends_list',
  }

  const current = loadLocalFriendsList().filter((f) => f.uid !== cleanFriend.uid)
  const next = [cleanFriend, ...current]
  saveLocalFriendsList(next)

  const fbUser = auth.currentUser
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    cleanFriend.uid !== fbUser.uid &&
    BLUEPRINT_LIMITS.idPattern.test(fbUser.uid) &&
    BLUEPRINT_LIMITS.idPattern.test(cleanFriend.uid)
  ) {
    try {
      await ensureUserFirestoreDocs(fbUser)
      await waitForUserSync(fbUser.uid)
      await setDoc(doc(db, 'users', fbUser.uid, 'friends', cleanFriend.uid), {
        friendUid: cleanFriend.uid,
        ownerUid: fbUser.uid,
        fullName: cleanFriend.fullName,
        username: cleanFriend.username,
        avatarUrl: cleanFriend.avatarUrl || '',
        location: cleanFriend.location || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    } catch (err) {
      if (!isOfflineError(err)) {
        handleFirestoreError(err, OperationType.CREATE, `users/${fbUser.uid}/friends/${cleanFriend.uid}`)
      }
    }
  }

  return next
}

export async function removeFriendFromList(friendUid: string): Promise<TravelMateFriend[]> {
  const next = loadLocalFriendsList().filter((f) => f.uid !== friendUid)
  saveLocalFriendsList(next)

  const fbUser = auth.currentUser
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(fbUser.uid) &&
    BLUEPRINT_LIMITS.idPattern.test(friendUid)
  ) {
    try {
      await deleteDoc(doc(db, 'users', fbUser.uid, 'friends', friendUid))
    } catch (err) {
      if (!isOfflineError(err)) {
        handleFirestoreError(err, OperationType.DELETE, `users/${fbUser.uid}/friends/${friendUid}`)
      }
    }
  }

  return next
}

interface SharedFeedInteractionsState {
  likedIds: string[]
  bookmarkedIds: string[]
  commentsById: Record<string, FeedComment[]>
  commentLikedIds?: string[]
  allowCommentsOverrides?: Record<string, boolean>
}

function loadSharedFeedInteractions(): SharedFeedInteractionsState {
  try {
    const raw = localStorage.getItem(getScopedFeedKey(SHARED_FEED_INTERACTIONS_KEY))
    if (!raw) {
      return {
        likedIds: [],
        bookmarkedIds: [],
        commentsById: {},
        commentLikedIds: [],
        allowCommentsOverrides: {},
      }
    }
    const p = JSON.parse(raw)
    return {
      likedIds: Array.isArray(p?.likedIds) ? p.likedIds : [],
      bookmarkedIds: Array.isArray(p?.bookmarkedIds) ? p.bookmarkedIds : [],
      commentsById: p?.commentsById && typeof p.commentsById === 'object' ? p.commentsById : {},
      commentLikedIds: Array.isArray(p?.commentLikedIds) ? p.commentLikedIds : [],
      allowCommentsOverrides:
        p?.allowCommentsOverrides && typeof p.allowCommentsOverrides === 'object'
          ? p.allowCommentsOverrides
          : {},
    }
  } catch {
    return {
      likedIds: [],
      bookmarkedIds: [],
      commentsById: {},
      commentLikedIds: [],
      allowCommentsOverrides: {},
    }
  }
}

function saveSharedFeedInteractions(state: SharedFeedInteractionsState) {
  try {
    localStorage.setItem(getScopedFeedKey(SHARED_FEED_INTERACTIONS_KEY), JSON.stringify(state))
  } catch {}
  window.dispatchEvent(new Event('travelmate_feed_updated'))
}

export function getSharedItemLocalInteraction(itemId: string) {
  const state = loadSharedFeedInteractions()
  const likedComments = new Set(state.commentLikedIds || [])
  const rawComments = state.commentsById[itemId] || []
  return {
    likedByMe: state.likedIds.includes(itemId),
    bookmarked: state.bookmarkedIds.includes(itemId),
    allowCommentsOverride: state.allowCommentsOverrides?.[itemId],
    extraComments: rawComments.map((c) => ({
      ...c,
      likedByMe: c.likedByMe || likedComments.has(c.id),
    })),
  }
}

export async function toggleRemoteSharedItemLike(itemId: string, _currentLikes: number): Promise<boolean> {
  const state = loadSharedFeedInteractions()
  const wasLiked = state.likedIds.includes(itemId)
  const optimisticNext = !wasLiked
  const likedIds = wasLiked ? state.likedIds.filter((x) => x !== itemId) : [...state.likedIds, itemId]
  saveSharedFeedInteractions({ ...state, likedIds })

  const fbUser = auth.currentUser
  const safeId = sanitizeFirestoreDocId(itemId, '')
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(fbUser.uid) &&
    BLUEPRINT_LIMITS.idPattern.test(safeId)
  ) {
    try {
      const itemRef = doc(db, 'sharedFeed', safeId)
      const likeRef = doc(db, 'sharedFeed', safeId, 'likes', fbUser.uid)
      const actualLiked = await runTransaction(db, async (tx) => {
        const [itemSnap, likeSnap] = await Promise.all([tx.get(itemRef), tx.get(likeRef)])
        if (!itemSnap.exists()) return optimisticNext
        const serverLikes = Number(itemSnap.data()?.likesCount)
        const baseLikes = Number.isFinite(serverLikes) && serverLikes >= 0 ? serverLikes : 0
        if (likeSnap.exists()) {
          if (baseLikes > 0) {
            tx.delete(likeRef)
            tx.update(itemRef, {
              likesCount: baseLikes - 1,
              updatedAt: serverTimestamp(),
            })
          }
          return false
        }
        tx.set(likeRef, {
          uid: fbUser.uid,
          itemId: safeId,
          createdAt: serverTimestamp(),
        })
        tx.update(itemRef, {
          likesCount: baseLikes + 1,
          updatedAt: serverTimestamp(),
        })
        return true
      })
      const freshState = loadSharedFeedInteractions()
      const syncedIds = actualLiked
        ? Array.from(new Set([...freshState.likedIds, itemId]))
        : freshState.likedIds.filter((x) => x !== itemId)
      saveSharedFeedInteractions({ ...freshState, likedIds: syncedIds })
      return actualLiked
    } catch {
      // Safe fallback to local interaction state when offline or seeded item
    }
  }

  return optimisticNext
}

export function toggleRemoteSharedItemBookmark(itemId: string): boolean {
  const state = loadSharedFeedInteractions()
  const exists = state.bookmarkedIds.includes(itemId)
  const bookmarkedIds = exists
    ? state.bookmarkedIds.filter((x) => x !== itemId)
    : [...state.bookmarkedIds, itemId]
  saveSharedFeedInteractions({ ...state, bookmarkedIds })
  return !exists
}

export async function fetchSharedFeedComments(itemId: string): Promise<FeedComment[]> {
  const safeItemId = sanitizeFirestoreDocId(itemId, '')
  const fbUser = auth.currentUser
  const localInter = getSharedItemLocalInteraction(itemId)
  if (
    !safeItemId ||
    !fbUser ||
    !isFirebaseAccountEligibleForFirestore(fbUser) ||
    !BLUEPRINT_LIMITS.idPattern.test(safeItemId)
  ) {
    return localInter.extraComments
  }

  try {
    const q = query(
      collection(db, 'sharedFeed', safeItemId, 'comments'),
      orderBy('createdAt', 'asc'),
      limit(50)
    )
    const snap = await getDocs(q)
    const likedSet = new Set(loadSharedFeedInteractions().commentLikedIds || [])
    const remoteComments: FeedComment[] = snap.docs.map((d) => {
      const data = d.data()
      const likedByMe = likedSet.has(d.id)
      return {
        id: String(data.id || d.id),
        authorUid: typeof data.authorUid === 'string' ? data.authorUid : undefined,
        authorName: String(data.authorName || 'Traveler'),
        authorHandle: `@${String(data.authorUsername || 'traveler').replace(/^@/, '')}`,
        authorAvatar:
          typeof data.authorAvatarUrl === 'string' && data.authorAvatarUrl
            ? data.authorAvatarUrl
            : undefined,
        text: String(data.text || ''),
        replyToHandle:
          typeof data.replyToHandle === 'string' && data.replyToHandle
            ? data.replyToHandle
            : undefined,
        likesCount: typeof data.likesCount === 'number' ? data.likesCount : 0,
        likedByMe,
        createdAt: timestampToIso(data.createdAt),
      }
    })
    const state = loadSharedFeedInteractions()
    saveSharedFeedInteractions({
      ...state,
      commentsById: {
        ...state.commentsById,
        [itemId]: remoteComments,
      },
    })
    return remoteComments
  } catch {
    return localInter.extraComments
  }
}

export function addRemoteSharedItemComment(
  itemId: string,
  authorName: string,
  authorHandle: string,
  text: string,
  options?: {
    authorUid?: string
    authorAvatar?: string
    replyToHandle?: string
  }
): void {
  const clean = text.trim().slice(0, 500)
  if (!clean) return
  const commentId = sanitizeFirestoreDocId(
    `sfcmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  )
  const state = loadSharedFeedInteractions()
  const existing = state.commentsById[itemId] || []
  const c: FeedComment = {
    id: commentId,
    authorUid: options?.authorUid,
    authorName,
    authorHandle,
    authorAvatar: options?.authorAvatar,
    text: clean,
    replyToHandle: options?.replyToHandle,
    likesCount: 0,
    likedByMe: false,
    createdAt: new Date().toISOString(),
  }
  saveSharedFeedInteractions({
    ...state,
    commentsById: {
      ...state.commentsById,
      [itemId]: [...existing, c],
    },
  })

  const fbUser = auth.currentUser
  const safeItemId = sanitizeFirestoreDocId(itemId, '')
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(fbUser.uid) &&
    BLUEPRINT_LIMITS.idPattern.test(safeItemId) &&
    BLUEPRINT_LIMITS.idPattern.test(commentId)
  ) {
    void (async () => {
      try {
        await ensureUserFirestoreDocs(fbUser)
        await waitForUserSync(fbUser.uid)
        const payload: Record<string, unknown> = {
          id: commentId,
          itemId: safeItemId,
          authorUid: fbUser.uid,
          authorName: (authorName || fbUser.displayName || 'Traveler').trim().slice(0, 80) || 'Traveler',
          authorUsername: sanitizeUsername(authorHandle.replace(/^@/, '') || 'traveler', fbUser.uid),
          text: clean,
          likesCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
        const safeAvatar = safeHttpUrl(options?.authorAvatar || fbUser.photoURL || '')
        if (safeAvatar) payload.authorAvatarUrl = safeAvatar
        if (options?.replyToHandle) {
          payload.replyToHandle = options.replyToHandle.trim().slice(0, 44)
        }
        await setDoc(doc(db, 'sharedFeed', safeItemId, 'comments', commentId), payload)
      } catch {
        // Local persistence still preserves comment on non-remote / offline items
      }
    })()
  }
}

export function toggleRemoteSharedCommentLike(
  itemId: string,
  commentId: string,
  currentLikes = 0
): void {
  const state = loadSharedFeedInteractions()
  const likedIds = state.commentLikedIds || []
  const wasLiked = likedIds.includes(commentId)
  const nextLikedIds = wasLiked
    ? likedIds.filter((x) => x !== commentId)
    : [...likedIds, commentId]
  const nextLikes = Math.max(0, currentLikes + (wasLiked ? -1 : 1))
  const existing = state.commentsById[itemId] || []
  saveSharedFeedInteractions({
    ...state,
    commentLikedIds: nextLikedIds,
    commentsById: {
      ...state.commentsById,
      [itemId]: existing.map((c) =>
        c.id === commentId ? { ...c, likedByMe: !wasLiked, likesCount: nextLikes } : c
      ),
    },
  })

  const fbUser = auth.currentUser
  const safeItemId = sanitizeFirestoreDocId(itemId, '')
  const safeCommentId = sanitizeFirestoreDocId(commentId, '')
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(fbUser.uid) &&
    BLUEPRINT_LIMITS.idPattern.test(safeItemId) &&
    BLUEPRINT_LIMITS.idPattern.test(safeCommentId)
  ) {
    const commentRef = doc(db, 'sharedFeed', safeItemId, 'comments', safeCommentId)
    const likeRef = doc(db, 'sharedFeed', safeItemId, 'comments', safeCommentId, 'likes', fbUser.uid)
    void runTransaction(db, async (tx) => {
      const [commentSnap, likeSnap] = await Promise.all([tx.get(commentRef), tx.get(likeRef)])
      if (!commentSnap.exists()) return null
      const serverLikes = Number(commentSnap.data()?.likesCount)
      const baseLikes = Number.isFinite(serverLikes) && serverLikes >= 0 ? serverLikes : 0
      if (likeSnap.exists()) {
        if (baseLikes > 0) {
          tx.delete(likeRef)
          tx.update(commentRef, {
            likesCount: baseLikes - 1,
            updatedAt: serverTimestamp(),
          })
        }
        return { liked: false, likesCount: Math.max(0, baseLikes - 1) }
      }
      tx.set(likeRef, {
        uid: fbUser.uid,
        itemId: safeItemId,
        commentId: safeCommentId,
        createdAt: serverTimestamp(),
      })
      tx.update(commentRef, {
        likesCount: baseLikes + 1,
        updatedAt: serverTimestamp(),
      })
      return { liked: true, likesCount: baseLikes + 1 }
    })
      .then((res) => {
        if (!res) return
        const fresh = loadSharedFeedInteractions()
        const currIds = fresh.commentLikedIds || []
        const syncedIds = res.liked
          ? Array.from(new Set([...currIds, commentId]))
          : currIds.filter((x) => x !== commentId)
        const currComments = fresh.commentsById[itemId] || []
        saveSharedFeedInteractions({
          ...fresh,
          commentLikedIds: syncedIds,
          commentsById: {
            ...fresh.commentsById,
            [itemId]: currComments.map((c) =>
              c.id === commentId ? { ...c, likedByMe: res.liked, likesCount: res.likesCount } : c
            ),
          },
        })
      })
      .catch(() => {})
  }
}

export function deleteRemoteSharedComment(itemId: string, commentId: string): void {
  const state = loadSharedFeedInteractions()
  const existing = state.commentsById[itemId] || []
  saveSharedFeedInteractions({
    ...state,
    commentsById: {
      ...state.commentsById,
      [itemId]: existing.filter((c) => c.id !== commentId),
    },
  })

  const fbUser = auth.currentUser
  const safeItemId = sanitizeFirestoreDocId(itemId, '')
  const safeCommentId = sanitizeFirestoreDocId(commentId, '')
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(safeItemId) &&
    BLUEPRINT_LIMITS.idPattern.test(safeCommentId)
  ) {
    void deleteDoc(doc(db, 'sharedFeed', safeItemId, 'comments', safeCommentId)).catch(() => {})
  }
}

export function toggleRemoteSharedAllowComments(itemId: string, nextAllow: boolean): void {
  const state = loadSharedFeedInteractions()
  saveSharedFeedInteractions({
    ...state,
    allowCommentsOverrides: {
      ...(state.allowCommentsOverrides || {}),
      [itemId]: nextAllow,
    },
  })

  const fbUser = auth.currentUser
  const safeItemId = sanitizeFirestoreDocId(itemId, '')
  if (
    fbUser &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(safeItemId)
  ) {
    void updateDoc(doc(db, 'sharedFeed', safeItemId), {
      allowComments: nextAllow,
      updatedAt: serverTimestamp(),
    }).catch(() => {})
  }
}

export function loadSharedCompletedTrips(): SharedCompletedTripPost[] {
  try {
    const raw = localStorage.getItem(SHARED_COMPLETED_TRIPS_KEY)
    if (!raw) return SEED_SHARED_COMPLETED_TRIPS
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) return SEED_SHARED_COMPLETED_TRIPS
    const seedById = new Map(SEED_SHARED_COMPLETED_TRIPS.map((s) => [s.id, s]))
    const normalizedStored = parsed.map((item: SharedCompletedTripPost) => {
      const seedMatch = seedById.get(item.id)
      if (!seedMatch) return item
      return {
        ...seedMatch,
        likesCount: Math.max(seedMatch.likesCount, item.likesCount ?? seedMatch.likesCount),
        likedByMe: Boolean(item.likedByMe),
        bookmarked: Boolean(item.bookmarked),
        comments: Array.isArray(item.comments) && item.comments.length > 0 ? item.comments : seedMatch.comments,
      }
    })
    const seenIds = new Set(normalizedStored.map((item: SharedCompletedTripPost) => item.id))
    const missingSeeds = SEED_SHARED_COMPLETED_TRIPS.filter((s) => !seenIds.has(s.id))
    return [...normalizedStored, ...missingSeeds]
  } catch {
    return SEED_SHARED_COMPLETED_TRIPS
  }
}

function saveSharedCompletedTrips(list: SharedCompletedTripPost[]) {
  try {
    localStorage.setItem(SHARED_COMPLETED_TRIPS_KEY, JSON.stringify(list))
  } catch {}
  window.dispatchEvent(new Event('travelmate_feed_updated'))
}

export function toggleSharedCompletedTripLike(id: string): SharedCompletedTripPost[] {
  const next = loadSharedCompletedTrips().map((t) => {
    if (t.id !== id) return t
    const liked = !t.likedByMe
    return { ...t, likedByMe: liked, likesCount: Math.max(0, t.likesCount + (liked ? 1 : -1)) }
  })
  saveSharedCompletedTrips(next)
  return next
}

export function likeSharedCompletedTripById(id: string): SharedCompletedTripPost[] {
  const curr = loadSharedCompletedTrips()
  const target = curr.find((t) => t.id === id)
  if (!target || target.likedByMe) return curr
  const next = curr.map((t) => (t.id === id ? { ...t, likedByMe: true, likesCount: t.likesCount + 1 } : t))
  saveSharedCompletedTrips(next)
  return next
}

export function toggleSharedCompletedTripBookmark(id: string): SharedCompletedTripPost[] {
  const next = loadSharedCompletedTrips().map((t) => (t.id === id ? { ...t, bookmarked: !t.bookmarked } : t))
  saveSharedCompletedTrips(next)
  return next
}

export function addSharedCompletedTripComment(
  id: string,
  authorName: string,
  authorHandle: string,
  text: string,
  options?: {
    authorUid?: string
    authorAvatar?: string
    replyToHandle?: string
  }
): SharedCompletedTripPost[] {
  const clean = text.trim()
  if (!clean) return loadSharedCompletedTrips()
  const next = loadSharedCompletedTrips().map((t) => {
    if (t.id !== id) return t
    const c: FeedComment = {
      id: `ctcmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      authorUid: options?.authorUid,
      authorName,
      authorHandle,
      authorAvatar: options?.authorAvatar,
      text: clean,
      replyToHandle: options?.replyToHandle,
      likesCount: 0,
      likedByMe: false,
      createdAt: new Date().toISOString(),
    }
    return { ...t, comments: [...(t.comments || []), c] }
  })
  saveSharedCompletedTrips(next)
  return next
}

export function toggleSharedCompletedTripCommentLike(
  tripId: string,
  commentId: string
): SharedCompletedTripPost[] {
  const next = loadSharedCompletedTrips().map((t) => {
    if (t.id !== tripId) return t
    return {
      ...t,
      comments: (t.comments || []).map((c) => {
        if (c.id !== commentId) return c
        const liked = !c.likedByMe
        return {
          ...c,
          likedByMe: liked,
          likesCount: Math.max(0, (c.likesCount || 0) + (liked ? 1 : -1)),
        }
      }),
    }
  })
  saveSharedCompletedTrips(next)
  return next
}

export function deleteSharedCompletedTripComment(
  tripId: string,
  commentId: string
): SharedCompletedTripPost[] {
  const next = loadSharedCompletedTrips().map((t) => {
    if (t.id !== tripId) return t
    return {
      ...t,
      comments: (t.comments || []).filter((c) => c.id !== commentId),
    }
  })
  saveSharedCompletedTrips(next)
  return next
}

export function toggleSharedCompletedTripAllowComments(
  tripId: string
): SharedCompletedTripPost[] {
  const next = loadSharedCompletedTrips().map((t) =>
    t.id === tripId ? { ...t, allowComments: t.allowComments === false } : t
  )
  saveSharedCompletedTrips(next)
  return next
}

export async function compressImageDataUrlForFirestore(
  rawDataUrl?: string,
  maxBytes = 240000
): Promise<string> {
  const val = String(rawDataUrl || '').trim()
  if (!val || !val.startsWith('data:image/')) return ''
  const isSafeMime = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(val)
  if (isSafeMime && val.length <= maxBytes) return val
  if (typeof document === 'undefined' || typeof Image === 'undefined') return ''
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Image load failed'))
      el.src = val
    })
    const maxDims = [1080, 840, 640, 480]
    const qualities = [0.76, 0.62, 0.48, 0.36]
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return ''
    for (let i = 0; i < maxDims.length; i++) {
      const scale = Math.min(1, maxDims[i] / Math.max(1, img.width, img.height))
      canvas.width = Math.max(1, Math.round(img.width * scale))
      canvas.height = Math.max(1, Math.round(img.height * scale))
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const out = canvas.toDataURL('image/jpeg', qualities[i])
      if (out.length <= maxBytes && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(out)) {
        return out
      }
    }
    return ''
  } catch {
    return ''
  }
}

export async function collectFollowingAndFriendUids(ownerUid?: string): Promise<string[]> {
  const unique = new Set<string>()
  const cleanOwner = String(ownerUid || '').trim()
  if (!cleanOwner || !BLUEPRINT_LIMITS.idPattern.test(cleanOwner)) return []

  const addUid = (raw?: unknown) => {
    const uid = String(raw || '').trim()
    if (
      uid &&
      uid !== cleanOwner &&
      !uid.startsWith('seed_') &&
      !uid.startsWith('pf_') &&
      uid.length <= BLUEPRINT_LIMITS.idMax &&
      BLUEPRINT_LIMITS.idPattern.test(uid) &&
      unique.size < 100
    ) {
      unique.add(uid)
    }
  }

  // Local caches first (friends, followers, following)
  for (const f of loadLocalFriendsList(cleanOwner)) addUid(f.uid)
  try {
    const rawFollow = localStorage.getItem(`travelmate_follow_state_v1_${cleanOwner}`)
    if (rawFollow) {
      const parsed = JSON.parse(rawFollow)
      if (Array.isArray(parsed?.followers)) parsed.followers.forEach((x: any) => addUid(x?.uid))
      if (Array.isArray(parsed?.following)) parsed.following.forEach((x: any) => addUid(x?.uid))
    }
  } catch {}

  const fbUser = auth.currentUser
  if (!fbUser || fbUser.uid !== cleanOwner || !isFirebaseAccountEligibleForFirestore(fbUser)) {
    return Array.from(unique)
  }

  const ready = await waitForFirestoreSubscriptionReady(cleanOwner)
  if (!ready) return Array.from(unique)

  await Promise.all([
    fetchFriendsList(cleanOwner)
      .then((list) => list.forEach((f) => addUid(f.uid)))
      .catch(() => {}),
    getDocs(
      query(
        collection(db, 'users', cleanOwner, 'followers'),
        where('targetUid', '==', cleanOwner),
        limit(100)
      )
    )
      .then((snap) =>
        snap.docs.forEach((d) => {
          const data = d.data()
          addUid(data?.followerUid || d.id)
        })
      )
      .catch(() => {}),
    getDocs(
      query(
        collection(db, 'users', cleanOwner, 'following'),
        where('ownerUid', '==', cleanOwner),
        limit(100)
      )
    )
      .then((snap) =>
        snap.docs.forEach((d) => {
          const data = d.data()
          addUid(data?.targetUid || d.id)
        })
      )
      .catch(() => {}),
  ])

  return Array.from(unique).slice(0, 100)
}

export async function publishSharedFeedItem(input: {
  id: string
  itemType: 'post' | 'reel' | 'completed_trip'
  postKind?: 'photo' | 'blog'
  audience: AudiencePreset
  allowComments?: boolean
  authorName: string
  authorHandle: string
  authorAvatar?: string
  title?: string
  location: string
  caption: string
  hashtags?: string[]
  taggedHandles?: string[]
  mediaSlides?: MediaSlide[]
  music?: MusicTrackInfo
  tripId?: string
  tripRoute?: string
  tripDays?: number
  tripDistanceKm?: number
  tripBudgetInr?: number
  tripFlag?: string
}): Promise<void> {
  const normAud = normalizeAudience(input.audience)
  if (normAud === 'Private') return

  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser) || !BLUEPRINT_LIMITS.idPattern.test(fbUser.uid)) {
    return
  }

  const ready = await waitForFirestoreSubscriptionReady(fbUser.uid)
  if (!ready) return

  const docId = sanitizeFirestoreDocId(input.id, `feed_${Date.now()}`)
  const fallbackCover = resolveTripCoverImage({ destination: input.location, title: input.title })

  const rawSlides = input.mediaSlides || []
  const slides = rawSlides
    .map((s) => ({ type: s.type, url: safeHttpUrl(s.url) }))
    .filter((s) => Boolean(s.url))
    .slice(0, 10)

  let previewData = ''
  if (slides.length === 0) {
    const firstDataImage = rawSlides.find(
      (s) => s.type === 'image' && String(s.url || '').startsWith('data:image/')
    )?.url || rawSlides.find((s) => String(s.poster || '').startsWith('data:image/'))?.poster
    if (firstDataImage) {
      previewData = await compressImageDataUrlForFirestore(firstDataImage, 240000)
    }
  }

  const mediaUrls = slides.length > 0 ? slides.map((s) => s.url) : previewData ? [] : [fallbackCover]
  const mediaTypes: Array<'image' | 'video'> =
    slides.length > 0 ? slides.map((s) => s.type) : ['image']

  let allowedFriendUids: string[] = []
  if (normAud === 'Friends') {
    allowedFriendUids = await collectFollowingAndFriendUids(fbUser.uid)
  }

  const hashtags = (input.hashtags || [])
    .map((h) => String(h).trim().slice(0, 48))
    .filter(Boolean)
    .slice(0, 12)

  const taggedHandles = Array.from(
    new Set(
      (input.taggedHandles || [])
        .map((h) => {
          const clean = String(h || '').trim().replace(/^@+/, '')
          return clean ? `@${clean}`.slice(0, 48) : ''
        })
        .filter(Boolean)
    )
  ).slice(0, 15)

  try {
    await ensureUserFirestoreDocs(fbUser)
    await waitForUserSync(fbUser.uid)

    const payload: Record<string, any> = {
      id: docId,
      itemType: input.itemType,
      authorUid: fbUser.uid,
      authorName: (input.authorName || fbUser.displayName || 'Traveler').trim().slice(0, BLUEPRINT_LIMITS.fullNameMax) || 'Traveler',
      authorUsername: sanitizeUsername(input.authorHandle.replace(/^@/, '') || fbUser.displayName || 'traveler', fbUser.uid),
      authorAvatarUrl: safeHttpUrl(input.authorAvatar || fbUser.photoURL || ''),
      audience: normAud,
      allowedFriendUids,
      title: String(input.title || '').trim().slice(0, 140),
      location: (input.location || 'Worldwide').trim().slice(0, BLUEPRINT_LIMITS.destinationMax) || 'Worldwide',
      caption: String(input.caption || '').trim().slice(0, 2200),
      hashtags,
      mediaUrls,
      mediaTypes,
      likesCount: 0,
      allowComments: input.allowComments !== false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }

    if (taggedHandles.length > 0) payload.taggedHandles = taggedHandles
    if (previewData) payload.previewData = previewData
    if (input.itemType === 'post') {
      payload.postKind = input.postKind || 'photo'
    }
    if (input.music) {
      payload.musicId = String(input.music.id || '').slice(0, 128)
      payload.musicTitle = String(input.music.title || '').slice(0, 120)
      payload.musicArtist = String(input.music.artist || '').slice(0, 120)
      const prevUrl = safeHttpUrl(input.music.previewUrl)
      if (prevUrl) payload.musicPreviewUrl = prevUrl
      if (input.music.soundscapeId) {
        payload.musicSoundscapeId = String(input.music.soundscapeId).slice(0, 64)
      }
    }
    if (input.tripId) payload.tripId = sanitizeFirestoreDocId(input.tripId, 'trip')
    if (input.tripRoute) payload.tripRoute = String(input.tripRoute).slice(0, 200)
    if (typeof input.tripDays === 'number') payload.tripDays = Math.max(0, Math.min(365, Math.round(input.tripDays)))
    if (typeof input.tripDistanceKm === 'number') payload.tripDistanceKm = Math.max(0, Math.min(100000, Math.round(input.tripDistanceKm)))
    if (typeof input.tripBudgetInr === 'number') payload.tripBudgetInr = Math.max(0, Math.min(100000000, Math.round(input.tripBudgetInr)))
    if (input.tripFlag) payload.tripFlag = String(input.tripFlag).slice(0, 16)

    await setDoc(doc(db, 'sharedFeed', docId), payload)
  } catch (err) {
    if (!isOfflineError(err)) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `sharedFeed/${docId}`)
      } catch {
        // Local persistence still preserves user's created post/reel/trip
      }
    }
  }
}

export async function shareCompletedTripToHome(
  trip: any,
  audience: 'Public' | 'Friends',
  author?: { uid?: string; name?: string; handle?: string; avatar?: string }
): Promise<SharedCompletedTripPost> {
  const tripId = sanitizeFirestoreDocId(String(trip?.id || trip?.destination || trip?.title || 'trip'))
  const shareId = sanitizeFirestoreDocId(`shared_trip_${tripId}_${Date.now().toString(36)}`)
  const destination = String(trip?.destination || trip?.name || trip?.title || 'Destination').trim()
  const title = String(trip?.title || `${destination} Journey`).trim()
  const origin = String(trip?.origin || '').trim()
  const routeSummary = String(
    trip?.routeSummary || trip?.route || (origin ? `${origin} → ${destination}` : destination)
  ).trim()
  const daysCount = Math.max(1, Number(trip?.daysCount || trip?.duration_days || trip?.itinerary?.length || 4) || 4)
  const distanceKm = Math.max(0, Math.round(Number(getAccurateTripDistanceKm(trip)) || 0))
  const budgetInr = Math.max(0, Math.round(Number(trip?.totalCost || trip?.totalBudgetInr || trip?.totalBudget || 25000) || 25000))
  const country = String(trip?.country || 'India').trim()
  const flag = String(trip?.flag || '🇮🇳').trim()

  const cover = resolveTripCoverImage(trip)
  const extraDayCover = DESTINATION_COVERS.defaultMountain !== cover ? DESTINATION_COVERS.defaultMountain : DESTINATION_COVERS.swiss
  const photos = [cover, extraDayCover]
  const caption = String(
    trip?.description ||
      `Completed our ${daysCount}-day trip to ${destination}${distanceKm > 0 ? ` (${distanceKm.toLocaleString('en-IN')} km)` : ''}!`
  ).trim()

  const authorName = (author?.name || 'Traveler').trim()
  const authorHandle = author?.handle?.startsWith('@') ? author.handle : `@${(author?.handle || 'traveler').replace(/^@/, '')}`

  const entry: SharedCompletedTripPost = {
    id: shareId,
    tripId,
    authorId: author?.uid || auth.currentUser?.uid || 'guest',
    authorName,
    authorHandle,
    authorAvatar: author?.avatar || undefined,
    title,
    destination,
    country,
    routeSummary,
    flag,
    daysCount,
    distanceKm,
    budgetInr,
    caption,
    photos,
    hashtags: [`#${destination.replace(/[^a-zA-Z0-9]/g, '') || 'Travel'}`],
    music: {
      id: 'cur-acoustic',
      soundscapeId: 'acoustic-wanderer',
      title: 'Acoustic Wanderer',
      artist: 'TravelMate Score',
      duration: '0:30',
      durationMs: 30000,
      source: 'Built-in Theme',
    },
    audience,
    likesCount: 0,
    likedByMe: false,
    bookmarked: false,
    comments: [],
    createdAt: new Date().toISOString(),
    isUserCreated: true,
  }

  const existing = loadSharedCompletedTrips().filter((t) => t.id !== entry.id)
  saveSharedCompletedTrips([entry, ...existing])

  await publishSharedFeedItem({
    id: entry.id,
    itemType: 'completed_trip',
    audience,
    authorName,
    authorHandle,
    authorAvatar: author?.avatar,
    title,
    location: destination,
    caption,
    hashtags: entry.hashtags,
    mediaSlides: entry.photos.map((url) => ({ type: 'image' as const, url })),
    music: entry.music,
    tripId,
    tripRoute: routeSummary,
    tripDays: daysCount,
    tripDistanceKm: distanceKm,
    tripBudgetInr: budgetInr,
    tripFlag: flag,
  })

  return entry
}

function mapFirestoreSharedDoc(id: string, data: Record<string, any>): FirestoreSharedFeedDoc {
  const mediaUrls = Array.isArray(data.mediaUrls) ? data.mediaUrls.map(String).filter(Boolean) : []
  const mediaTypes: Array<'image' | 'video'> = Array.isArray(data.mediaTypes)
    ? data.mediaTypes.map((t: any) => (t === 'video' ? 'video' : 'image'))
    : mediaUrls.map(() => 'image')

  const music: MusicTrackInfo | undefined = data.musicTitle
    ? {
        id: String(data.musicId || `sfm_${id}`),
        title: String(data.musicTitle),
        artist: String(data.musicArtist || 'TravelMate Score'),
        previewUrl: typeof data.musicPreviewUrl === 'string' && data.musicPreviewUrl ? data.musicPreviewUrl : undefined,
        soundscapeId:
          typeof data.musicSoundscapeId === 'string' && data.musicSoundscapeId
            ? data.musicSoundscapeId
            : undefined,
        duration: '0:30',
        durationMs: 30000,
      }
    : undefined

  return {
    id: String(data.id || id),
    itemType:
      data.itemType === 'reel' || data.itemType === 'completed_trip' ? data.itemType : 'post',
    postKind: data.postKind === 'blog' ? 'blog' : 'photo',
    authorUid: String(data.authorUid || ''),
    authorName: String(data.authorName || 'Traveler'),
    authorUsername: String(data.authorUsername || 'traveler'),
    authorAvatarUrl:
      typeof data.authorAvatarUrl === 'string' && data.authorAvatarUrl ? data.authorAvatarUrl : undefined,
    audience: data.audience === 'Friends' ? 'Friends' : 'Public',
    allowedFriendUids: Array.isArray(data.allowedFriendUids) ? data.allowedFriendUids.map(String) : [],
    title: typeof data.title === 'string' && data.title ? data.title : undefined,
    location: String(data.location || 'Worldwide'),
    caption: String(data.caption || ''),
    hashtags: Array.isArray(data.hashtags) ? data.hashtags.map(String) : [],
    taggedHandles: Array.isArray(data.taggedHandles) ? data.taggedHandles.map(String).filter(Boolean) : undefined,
    previewData:
      typeof data.previewData === 'string' && data.previewData.startsWith('data:image/')
        ? data.previewData
        : undefined,
    mediaUrls:
      mediaUrls.length > 0
        ? mediaUrls
        : typeof data.previewData === 'string' && data.previewData.startsWith('data:image/')
          ? [data.previewData]
          : [DESTINATION_COVERS.defaultMountain],
    mediaTypes,
    music,
    tripId: typeof data.tripId === 'string' && data.tripId ? data.tripId : undefined,
    tripRoute: typeof data.tripRoute === 'string' && data.tripRoute ? data.tripRoute : undefined,
    tripDays: typeof data.tripDays === 'number' ? data.tripDays : undefined,
    tripDistanceKm: typeof data.tripDistanceKm === 'number' ? data.tripDistanceKm : undefined,
    tripBudgetInr: typeof data.tripBudgetInr === 'number' ? data.tripBudgetInr : undefined,
    tripFlag: typeof data.tripFlag === 'string' && data.tripFlag ? data.tripFlag : undefined,
    likesCount: typeof data.likesCount === 'number' ? data.likesCount : 0,
    allowComments: data.allowComments !== false,
    createdAt: timestampToIso(data.createdAt),
  }
}

export async function refreshSharedFeedAudienceCircles(ownerUid?: string): Promise<void> {
  const fbUser = auth.currentUser
  const cleanOwner = String(ownerUid || fbUser?.uid || '').trim()
  if (!fbUser || fbUser.uid !== cleanOwner || !isFirebaseAccountEligibleForFirestore(fbUser)) {
    return
  }
  const ready = await waitForFirestoreSubscriptionReady(cleanOwner)
  if (!ready) return
  try {
    const circleUids = await collectFollowingAndFriendUids(cleanOwner)
    const snap = await getDocs(
      query(
        collection(db, 'sharedFeed'),
        where('authorUid', '==', cleanOwner),
        limit(25)
      )
    )
    const updates = snap.docs
      .filter((d) => d.data()?.audience === 'Friends')
      .map((d) => {
        const existing = Array.isArray(d.data()?.allowedFriendUids)
          ? d.data().allowedFriendUids.map(String)
          : []
        const mergedSet = new Set([...existing, ...circleUids])
        const nextAllowed = Array.from(mergedSet)
          .filter((u) => u && u !== cleanOwner && BLUEPRINT_LIMITS.idPattern.test(u))
          .slice(0, 100)
        if (
          nextAllowed.length === existing.length &&
          nextAllowed.every((u, idx) => u === existing[idx])
        ) {
          return Promise.resolve()
        }
        return updateDoc(doc(db, 'sharedFeed', d.id), {
          allowedFriendUids: nextAllowed,
          updatedAt: serverTimestamp(),
        }).catch(() => {})
      })
    await Promise.all(updates)
  } catch {
    // Best effort audience sync
  }
}

export async function fetchSharedFeedFromFirestore(viewerUid?: string): Promise<FirestoreSharedFeedDoc[]> {
  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser) || !viewerUid || fbUser.uid !== viewerUid) {
    return []
  }

  const ready = await waitForFirestoreSubscriptionReady(viewerUid)
  if (!ready) {
    return []
  }

  const merged = new Map<string, FirestoreSharedFeedDoc>()

  const runSafeQuery = async (q: ReturnType<typeof query>) => {
    try {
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
      snap.docs.forEach((d) => {
        merged.set(d.id, mapFirestoreSharedDoc(d.id, d.data() as Record<string, any>))
      })
    } catch (err) {
      if (!isOfflineError(err)) {
        console.warn('Unable to query sharedFeed slice:', err)
      }
    }
  }

  await Promise.all([
    runSafeQuery(query(collection(db, 'sharedFeed'), where('audience', '==', 'Public'), limit(40))),
    runSafeQuery(
      query(
        collection(db, 'sharedFeed'),
        where('allowedFriendUids', 'array-contains', viewerUid),
        limit(40)
      )
    ),
    runSafeQuery(query(collection(db, 'sharedFeed'), where('authorUid', '==', viewerUid), limit(40))),
  ])

  return Array.from(merged.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  )
}

export async function deleteSharedFeedItem(itemId: string): Promise<void> {
  const safeId = sanitizeFirestoreDocId(itemId, '')
  if (!safeId) return
  const fbUser = auth.currentUser
  if (
    !fbUser ||
    !isFirebaseAccountEligibleForFirestore(fbUser) ||
    !BLUEPRINT_LIMITS.idPattern.test(safeId)
  ) {
    return
  }
  try {
    await deleteDoc(doc(db, 'sharedFeed', safeId))
  } catch (err) {
    if (!isOfflineError(err)) {
      console.warn('Unable to delete sharedFeed item:', err)
    }
  }
}

