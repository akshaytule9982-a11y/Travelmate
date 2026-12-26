import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Bell,
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  ExternalLink,
  Film,
  Flag,
  Globe,
  Heart,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import InstagramMediaCarousel, { CarouselDots } from '../components/InstagramMediaCarousel'
import PostCommentsSheet from '../components/PostCommentsSheet'
import { ReportModal, type ReportTargetDescriptor } from '../components/ReportModal'
import { OFFICIAL_MARK_URL } from '../components/TravelMateLogo'
import { useVideoCall } from '../contexts/VideoCallContext'
import { findTripRegistryMeta } from '../data/tripRegistry'
import { useAuth } from '../hooks/useAuth'
import {
  FILTER_CSS,
  addPostComment,
  addReelComment,
  deleteFeedPost,
  deletePostComment,
  deleteReel,
  deleteReelComment,
  downloadFilteredImage,
  fetchSharedStoriesFromFirestore,
  formatInstagramShortTime,
  likePostById,
  loadFeedPosts,
  loadReels,
  loadStoryGroups,
  loadVideoObjectUrlFromIdb,
  refreshStoryAudienceCircles,
  togglePostAllowComments,
  togglePostBookmark,
  togglePostCommentLike,
  togglePostLike,
  toggleReelAllowComments,
  toggleReelBookmark,
  toggleReelCommentLike,
  toggleReelLike,
  type BlogSection,
  type CreatedPost,
  type CreatedReel,
  type FeedComment,
  type FilterPreset,
  type MusicTrackInfo,
  type TemplatePreset,
  type TextOverlayConfig,
  type TravelStoryGroup,
  type AspectRatioPreset,
} from '../lib/createStore'
import { DESTINATION_COVERS } from '../lib/destinationCovers'
import { musicPlayer, type PlaybackState } from '../lib/musicPlayer'
import { loadUserProfile } from '../lib/profile'
import {
  addFriendToList,
  addRemoteSharedItemComment,
  addSharedCompletedTripComment,
  deleteRemoteSharedComment,
  deleteSharedCompletedTripComment,
  fetchFriendsList,
  fetchSharedFeedComments,
  fetchSharedFeedFromFirestore,
  getSharedItemLocalInteraction,
  likeSharedCompletedTripById,
  loadSharedCompletedTrips,
  normalizeAudience,
  refreshSharedFeedAudienceCircles,
  removeFriendFromList,
  toggleRemoteSharedAllowComments,
  toggleRemoteSharedCommentLike,
  toggleRemoteSharedItemBookmark,
  toggleRemoteSharedItemLike,
  toggleSharedCompletedTripAllowComments,
  toggleSharedCompletedTripBookmark,
  toggleSharedCompletedTripCommentLike,
  toggleSharedCompletedTripLike,
  type FirestoreSharedFeedDoc,
  type MediaSlide,
  type SharedCompletedTripPost,
  type TravelMateFriend,
} from '../lib/sharedFeed'
import {
  loadReadNotificationIds,
  buildActivityNotifications,
} from '../lib/notificationsFeed'
import {
  getPermissionStatus,
  pickDeviceContactsWithPermission,
  requestAppPermission,
} from '../lib/permissions'
import {
  searchTravelMateAccounts,
  subscribeToTripNotifications,
  type TravelerBuddyAccount,
  type TripBuddyInvite,
} from '../lib/tripBuddies'
import { isFirebaseAccountEligibleForFirestore } from '../lib/userSync'
import {
  fetchFollowLists,
  isAuthorFollowedOrFriend,
  loadLocalFollowState,
  type FollowUserEntry,
} from '../lib/followList'

interface UnifiedHomeItem {
  id: string
  source: 'local-post' | 'local-reel' | 'local-trip' | 'remote-shared'
  itemType: 'post' | 'reel' | 'completed_trip'
  postKind?: 'photo' | 'blog'
  authorId: string
  authorName: string
  authorHandle: string
  authorAvatar?: string
  audience: 'Public' | 'Friends'
  location: string
  title?: string
  caption: string
  hashtags: string[]
  slides: MediaSlide[]
  filter: FilterPreset
  aspectRatio: AspectRatioPreset
  template: TemplatePreset
  textOverlay?: TextOverlayConfig
  stickerOverlay?: string
  taggedPeople: string[]
  music?: MusicTrackInfo
  linkUrl?: string
  allowComments: boolean
  blogCategory?: string
  readMinutes?: number
  blogSections?: BlogSection[]
  tripId?: string
  tripRoute?: string
  tripDays?: number
  tripDistanceKm?: number
  tripBudgetInr?: number
  tripFlag?: string
  reelDurationSec?: number
  likesCount: number
  likedByMe: boolean
  bookmarked: boolean
  comments: FeedComment[]
  createdAt: string
  isUserCreated?: boolean
}

export default function HomeFeed() {
  const nav = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { user, firebaseUser } = useAuth()
  const { unreadMessagesCount } = useVideoCall()

  const [posts, setPosts] = useState<CreatedPost[]>(() => loadFeedPosts())
  const [reels, setReels] = useState<CreatedReel[]>(() => loadReels())
  const [sharedTrips, setSharedTrips] = useState<SharedCompletedTripPost[]>(() =>
    loadSharedCompletedTrips()
  )
  const [remoteSharedDocs, setRemoteSharedDocs] = useState<FirestoreSharedFeedDoc[]>([])
  const [friendsList, setFriendsList] = useState<TravelMateFriend[]>([])
  const [followersList, setFollowersList] = useState<FollowUserEntry[]>(
    () => loadLocalFollowState(user?.uid || user?.id).followers
  )
  const [followingList, setFollowingList] = useState<FollowUserEntry[]>(
    () => loadLocalFollowState(user?.uid || user?.id).following
  )
  const [reelVideoUrls, setReelVideoUrls] = useState<Record<string, string>>({})
  const [postVideoUrls, setPostVideoUrls] = useState<Record<string, string>>({})

  const [search, setSearch] = useState(() => searchParams.get('q') || '')

  useEffect(() => {
    const q = searchParams.get('q')
    if (q) {
      setSearch(q)
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])
  const [authorFilter, setAuthorFilter] = useState<{ name: string; handle: string } | null>(null)
  const [openCommentsId, setOpenCommentsId] = useState<string | null>(null)
  const [commentsLoadingId, setCommentsLoadingId] = useState<string | null>(null)
  const [expandedCaptions, setExpandedCaptions] = useState<Record<string, boolean>>({})
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({})
  const [carouselIdx, setCarouselIdx] = useState<Record<string, number>>({})
  const [readingBlogId, setReadingBlogId] = useState<string | null>(null)
  const [lightboxItemId, setLightboxItemId] = useState<string | null>(null)
  const [postMenuId, setPostMenuId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [playback, setPlayback] = useState<PlaybackState>(() => musicPlayer.getState())
  const [audioMuted, setAudioMuted] = useState(false)
  const [activeFeedId, setActiveFeedId] = useState<string | null>(null)
  const [incomingInvites, setIncomingInvites] = useState<TripBuddyInvite[]>([])
  const [sentAcceptedInvites, setSentAcceptedInvites] = useState<TripBuddyInvite[]>([])
  const [notifReadIds, setNotifReadIds] = useState<Set<string>>(() =>
    loadReadNotificationIds(user?.uid || user?.id)
  )

  const [viewerName, setViewerName] = useState('Traveler')
  const [viewerHandle, setViewerHandle] = useState('@travelmate')
  const [viewerAvatar, setViewerAvatar] = useState<string | undefined>(undefined)

  const [storyGroups, setStoryGroups] = useState<TravelStoryGroup[]>(() =>
    loadStoryGroups({ uid: user?.uid || user?.id })
  )

  // Friends List Drawer/Modal state
  const [friendsModalOpen, setFriendsModalOpen] = useState(false)
  const [friendSearchQuery, setFriendSearchQuery] = useState('')
  const [friendCandidates, setFriendCandidates] = useState<TravelerBuddyAccount[]>([])
  const [friendSearching, setFriendSearching] = useState(false)
  const [contactsPermissionGranted, setContactsPermissionGranted] = useState<boolean>(
    () => getPermissionStatus('contacts') === 'granted'
  )

  const [, setLocalInteractionTick] = useState(0)
  const [reportTarget, setReportTarget] = useState<ReportTargetDescriptor | null>(null)

  const storyTrayRef = useRef<HTMLDivElement | null>(null)
  const lightboxTrackRef = useRef<HTMLDivElement | null>(null)
  const lightboxTouchingRef = useRef(false)
  const cardRefs = useRef<Record<string, HTMLElement | null>>({})

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg)
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr))
    }, 2200)
  }, [])

  useEffect(() => {
    const unsubAudio = musicPlayer.subscribe(setPlayback)
    return () => {
      unsubAudio()
      musicPlayer.stop()
    }
  }, [])

  const refreshRemoteSharedAndFriends = useCallback(async () => {
    const viewerId = user?.uid || user?.id
    const firestoreUid = isFirebaseAccountEligibleForFirestore(firebaseUser) ? user?.uid : undefined
    const [friends, followGraph, remote, remoteStories] = await Promise.all([
      fetchFriendsList(firestoreUid),
      fetchFollowLists(viewerId),
      firestoreUid ? fetchSharedFeedFromFirestore(firestoreUid) : Promise.resolve([]),
      firestoreUid ? fetchSharedStoriesFromFirestore(firestoreUid) : Promise.resolve([]),
    ])
    setFriendsList(friends)
    setFollowersList(followGraph.followers)
    setFollowingList(followGraph.following)
    setRemoteSharedDocs(remote)
    setStoryGroups(
      loadStoryGroups(
        {
          uid: viewerId,
          name: viewerName,
          handle: viewerHandle,
          avatar: viewerAvatar,
        },
        firestoreUid ? remoteStories : undefined
      )
    )
  }, [firebaseUser, user?.uid, user?.id, viewerName, viewerHandle, viewerAvatar])

  useEffect(() => {
    const latest = loadLocalFollowState(user?.uid || user?.id)
    setFollowersList(latest.followers)
    setFollowingList(latest.following)
  }, [user?.uid, user?.id])

  useEffect(() => {
    void refreshRemoteSharedAndFriends()
  }, [refreshRemoteSharedAndFriends])

  useEffect(() => {
    const syncFeed = () => {
      setPosts(loadFeedPosts())
      setReels(loadReels())
      setSharedTrips(loadSharedCompletedTrips())
      setLocalInteractionTick((t) => t + 1)
    }
    const syncFriends = () => {
      const firestoreUid = isFirebaseAccountEligibleForFirestore(firebaseUser) ? user?.uid : undefined
      if (firestoreUid) {
        void refreshSharedFeedAudienceCircles(firestoreUid)
        void refreshStoryAudienceCircles(firestoreUid)
      }
      void refreshRemoteSharedAndFriends()
    }
    const syncFollow = () => {
      const latest = loadLocalFollowState(user?.uid || user?.id)
      setFollowersList(latest.followers)
      setFollowingList(latest.following)
      const firestoreUid = isFirebaseAccountEligibleForFirestore(firebaseUser) ? user?.uid : undefined
      if (firestoreUid) {
        void refreshSharedFeedAudienceCircles(firestoreUid)
        void refreshStoryAudienceCircles(firestoreUid)
      }
      void refreshRemoteSharedAndFriends()
    }
    const syncStories = () =>
      setStoryGroups(
        loadStoryGroups({
          uid: user?.uid || user?.id,
          name: viewerName,
          handle: viewerHandle,
          avatar: viewerAvatar,
        })
      )

    window.addEventListener('travelmate_feed_updated', syncFeed)
    window.addEventListener('travelmate_reels_updated', syncFeed)
    window.addEventListener('travelmate_friends_updated', syncFriends)
    window.addEventListener('travelmate_follow_updated', syncFollow)
    window.addEventListener('travelmate_stories_updated', syncStories)
    window.addEventListener('storage', syncFeed)
    window.addEventListener('storage', syncFollow)
    window.addEventListener('storage', syncStories)
    return () => {
      window.removeEventListener('travelmate_feed_updated', syncFeed)
      window.removeEventListener('travelmate_reels_updated', syncFeed)
      window.removeEventListener('travelmate_friends_updated', syncFriends)
      window.removeEventListener('travelmate_follow_updated', syncFollow)
      window.removeEventListener('travelmate_stories_updated', syncStories)
      window.removeEventListener('storage', syncFeed)
      window.removeEventListener('storage', syncFollow)
      window.removeEventListener('storage', syncStories)
    }
  }, [user?.uid, user?.id, viewerName, viewerHandle, viewerAvatar, refreshRemoteSharedAndFriends])

  useEffect(() => {
    setStoryGroups(
      loadStoryGroups({
        uid: user?.uid || user?.id,
        name: viewerName,
        handle: viewerHandle,
        avatar: viewerAvatar,
      })
    )
  }, [user?.uid, user?.id, viewerName, viewerHandle, viewerAvatar])

  // Resolve IndexedDB video blobs for local uploaded video reels
  useEffect(() => {
    let active = true
    const createdUrls: string[] = []
    Promise.all(
      reels
        .filter((r) => r.mediaType === 'video' && r.videoIdbKey && !reelVideoUrls[r.id])
        .map(async (r) => {
          const url = await loadVideoObjectUrlFromIdb(r.videoIdbKey!)
          return { id: r.id, url }
        })
    ).then((resolved) => {
      if (!active) return
      const next: Record<string, string> = {}
      for (const item of resolved) {
        if (item.url) {
          next[item.id] = item.url
          createdUrls.push(item.url)
        }
      }
      if (Object.keys(next).length > 0) {
        setReelVideoUrls((prev) => ({ ...prev, ...next }))
      }
    })
    return () => {
      active = false
      for (const u of createdUrls) {
        URL.revokeObjectURL(u)
      }
    }
  }, [reels])

  // Resolve IndexedDB video blobs for local photo-to-music video posts
  useEffect(() => {
    let active = true
    const createdUrls: string[] = []
    Promise.all(
      posts
        .filter((p) => p.videoIdbKey && !postVideoUrls[p.id])
        .map(async (p) => {
          const url = await loadVideoObjectUrlFromIdb(p.videoIdbKey!)
          return { id: p.id, url }
        })
    ).then((resolved) => {
      if (!active) return
      const next: Record<string, string> = {}
      for (const item of resolved) {
        if (item.url) {
          next[item.id] = item.url
          createdUrls.push(item.url)
        }
      }
      if (Object.keys(next).length > 0) {
        setPostVideoUrls((prev) => ({ ...prev, ...next }))
      }
    })
    return () => {
      active = false
      for (const u of createdUrls) {
        URL.revokeObjectURL(u)
      }
    }
  }, [posts])

  useEffect(() => {
    if (!postMenuId) return
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target?.closest('[data-post-menu]')) {
        setPostMenuId(null)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [postMenuId])

  useEffect(() => {
    let active = true
    const syncProfile = () => {
      loadUserProfile(
        user
          ? { id: user.id, email: user.email, user_metadata: user.user_metadata }
          : undefined
      ).then(({ profile }) => {
        if (!active) return
        setViewerName(profile.full_name || 'Traveler')
        setViewerHandle(profile.username ? `@${profile.username.replace(/^@/, '')}` : '@traveler')
        setViewerAvatar(profile.avatar_url || undefined)
      })
    }
    syncProfile()
    window.addEventListener('travelmate_profile_updated', syncProfile)
    return () => {
      active = false
      window.removeEventListener('travelmate_profile_updated', syncProfile)
    }
  }, [user])

  useEffect(() => {
    const uid = user?.uid || user?.id
    setNotifReadIds(loadReadNotificationIds(uid))
    const syncRead = () => setNotifReadIds(loadReadNotificationIds(uid))
    window.addEventListener('travelmate_notifications_updated', syncRead)
    return () => window.removeEventListener('travelmate_notifications_updated', syncRead)
  }, [user?.uid, user?.id])

  useEffect(() => {
    if (!isFirebaseAccountEligibleForFirestore(firebaseUser) || !user?.uid) {
      setIncomingInvites([])
      setSentAcceptedInvites([])
      return
    }
    return subscribeToTripNotifications(user.uid, (incoming, accepted) => {
      setIncomingInvites(incoming)
      setSentAcceptedInvites(accepted)
    })
  }, [firebaseUser, user?.uid])

  // Search TravelMate accounts when Friends modal opens (requires explicit Contacts permission)
  useEffect(() => {
    if (!friendsModalOpen) return
    let active = true
    const runSearch = async () => {
      if (getPermissionStatus('contacts') !== 'granted') {
        const ok = await requestAppPermission(
          'contacts',
          'Allow TravelMate to access your contacts and friends directory to discover travelers and add friends.'
        )
        if (!active) return
        setContactsPermissionGranted(ok)
        if (!ok) {
          setFriendCandidates([])
          setFriendSearching(false)
          return
        }
      } else {
        setContactsPermissionGranted(true)
      }
      setFriendSearching(true)
      const res = await searchTravelMateAccounts(friendSearchQuery, user?.uid).finally(() => {
        if (active) setFriendSearching(false)
      })
      if (active) setFriendCandidates(res)
    }
    const timer = window.setTimeout(() => {
      void runSearch()
    }, 180)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [friendsModalOpen, friendSearchQuery, user?.uid])

  const friendUidSet = useMemo(() => new Set(friendsList.map((f) => f.uid)), [friendsList])
  const friendHandleSet = useMemo(
    () => new Set(friendsList.map((f) => `@${f.username.replace(/^@/, '').toLowerCase()}`)),
    [friendsList]
  )

  const viewerUids = useMemo(() => {
    const ids = [user?.id, user?.uid].filter(Boolean).map(String)
    return new Set(ids.length > 0 ? ids : ['guest', 'local-user'])
  }, [user?.id, user?.uid])

  const canSeeAudience = useCallback(
    (
      rawAud: string | undefined,
      authorId: string,
      authorHandle: string,
      allowedFriendUids?: string[]
    ) => {
      const norm = normalizeAudience(rawAud)
      const isSelf =
        viewerUids.has(authorId) ||
        (Boolean(viewerHandle) &&
          authorHandle.replace(/^@/, '').toLowerCase() ===
            viewerHandle.replace(/^@/, '').toLowerCase())
      if (isSelf) return true
      if (norm === 'Private') return false
      const inAllowed = Boolean(
        allowedFriendUids &&
          allowedFriendUids.some((uid) => viewerUids.has(uid))
      )
      // Respect user preference while ensuring followed friends & followers see each other's posts
      return (
        inAllowed ||
        friendUidSet.has(authorId) ||
        friendHandleSet.has(authorHandle.toLowerCase()) ||
        isAuthorFollowedOrFriend(
          { uid: authorId, username: authorHandle },
          friendsList,
          followingList
        )
      )
    },
    [viewerUids, viewerHandle, friendUidSet, friendHandleSet, friendsList, followingList]
  )

  const unifiedFeedItems = useMemo<UnifiedHomeItem[]>(() => {
    const itemsMap = new Map<string, UnifiedHomeItem>()

    // 1. Posts (Photo & Blog)
    for (const p of posts) {
      if (!canSeeAudience(p.audience, p.authorId, p.authorHandle)) continue
      const normAud = normalizeAudience(p.audience) === 'Friends' ? 'Friends' : 'Public'
      const resolvedPostVideoUrl = postVideoUrls[p.id]
      const slides: MediaSlide[] = resolvedPostVideoUrl
        ? [
            {
              type: 'video' as const,
              url: resolvedPostVideoUrl,
              poster: p.photos?.[0] || undefined,
            },
          ]
        : p.mediaSlides && p.mediaSlides.length > 0
          ? p.mediaSlides
          : (p.photos && p.photos.length > 0 ? p.photos : [DESTINATION_COVERS.defaultMountain]).map(
              (url) => ({ type: 'image' as const, url })
            )
      itemsMap.set(p.id, {
        id: p.id,
        source: 'local-post',
        itemType: 'post',
        postKind: p.kind,
        authorId: p.authorId,
        authorName: p.authorName,
        authorHandle: p.authorHandle,
        authorAvatar: p.authorAvatar,
        audience: normAud,
        location: p.location,
        title: p.blogTitle,
        caption: p.caption,
        hashtags: p.hashtags || [],
        slides,
        filter: p.filter || 'original',
        aspectRatio: p.aspectRatio || '4:5',
        template: p.template || 'none',
        textOverlay: p.textOverlay,
        stickerOverlay: p.stickerOverlay,
        taggedPeople: p.taggedPeople || [],
        music: p.music,
        linkUrl: p.linkUrl,
        allowComments: p.allowComments !== false,
        blogCategory: p.blogCategory,
        readMinutes: p.readMinutes,
        blogSections: p.blogSections,
        likesCount: p.likesCount,
        likedByMe: Boolean(p.likedByMe),
        bookmarked: Boolean(p.bookmarked),
        comments: p.comments || [],
        createdAt: p.createdAt,
        isUserCreated: p.isUserCreated,
      })
    }

    // 2. Reels (Video & Multi-Frame Travel Reels shared Publicly or with Friends)
    for (const r of reels) {
      if (!canSeeAudience(r.audience, r.authorId, r.authorHandle)) continue
      const normAud = normalizeAudience(r.audience) === 'Friends' ? 'Friends' : 'Public'
      const reelKey = `reel_item_${r.id}`
      const localVidUrl = reelVideoUrls[r.id] || r.videoDataUrl
      const frameSlides: MediaSlide[] = (
        r.frames && r.frames.length > 0 ? r.frames : [DESTINATION_COVERS.kedarnath]
      ).map((url) => ({ type: 'image' as const, url }))
      const slides: MediaSlide[] = localVidUrl
        ? [{ type: 'video', url: localVidUrl, poster: r.frames?.[0] }, ...frameSlides]
        : frameSlides

      itemsMap.set(reelKey, {
        id: reelKey,
        source: 'local-reel',
        itemType: 'reel',
        authorId: r.authorId,
        authorName: r.authorName,
        authorHandle: r.authorHandle,
        authorAvatar: r.authorAvatar,
        audience: normAud,
        location: r.location,
        title: r.title,
        caption: r.caption,
        hashtags: r.hashtags || [],
        slides,
        filter: r.filter || 'original',
        aspectRatio: '4:5',
        template: 'none',
        taggedPeople: r.taggedPeople || [],
        music: r.music,
        allowComments: r.allowComments !== false,
        reelDurationSec: r.durationSec,
        tripId: r.id,
        likesCount: r.likesCount,
        likedByMe: Boolean(r.likedByMe),
        bookmarked: Boolean(r.bookmarked),
        comments: r.comments || [],
        createdAt: r.createdAt,
        isUserCreated: r.isUserCreated,
      })
    }

    // 3. Completed Trips shared Publicly or with Friends
    for (const t of sharedTrips) {
      if (!canSeeAudience(t.audience, t.authorId, t.authorHandle)) continue
      const slides: MediaSlide[] = (
        t.photos && t.photos.length > 0 ? t.photos : [DESTINATION_COVERS.ladakh]
      ).map((url) => ({ type: 'image' as const, url }))
      itemsMap.set(t.id, {
        id: t.id,
        source: 'local-trip',
        itemType: 'completed_trip',
        authorId: t.authorId,
        authorName: t.authorName,
        authorHandle: t.authorHandle,
        authorAvatar: t.authorAvatar,
        audience: t.audience,
        location: t.destination,
        title: t.title,
        caption: t.caption,
        hashtags: t.hashtags || [],
        slides,
        filter: 'original',
        aspectRatio: '4:5',
        template: 'none',
        taggedPeople: [],
        music: t.music,
        allowComments: t.allowComments !== false,
        tripId: t.tripId,
        tripRoute: t.routeSummary,
        tripDays: t.daysCount,
        tripDistanceKm: t.distanceKm,
        tripBudgetInr: t.budgetInr,
        tripFlag: t.flag,
        likesCount: t.likesCount,
        likedByMe: Boolean(t.likedByMe),
        bookmarked: Boolean(t.bookmarked),
        comments: t.comments || [],
        createdAt: t.createdAt,
        isUserCreated: t.isUserCreated,
      })
    }

    // 4. Live Firestore /sharedFeed items from other users (deduping already-local IDs)
    for (const docItem of remoteSharedDocs) {
      if (itemsMap.has(docItem.id) || itemsMap.has(`reel_item_${docItem.id}`)) continue
      const handle = `@${docItem.authorUsername.replace(/^@/, '')}`
      if (!canSeeAudience(docItem.audience, docItem.authorUid, handle, docItem.allowedFriendUids)) continue
      const inter = getSharedItemLocalInteraction(docItem.id)
      const slides: MediaSlide[] = docItem.mediaUrls.map((url, idx) => ({
        type: docItem.mediaTypes?.[idx] === 'video' ? 'video' : 'image',
        url,
      }))
      itemsMap.set(docItem.id, {
        id: docItem.id,
        source: 'remote-shared',
        itemType: docItem.itemType,
        postKind: docItem.postKind,
        authorId: docItem.authorUid,
        authorName: docItem.authorName,
        authorHandle: handle,
        authorAvatar: docItem.authorAvatarUrl,
        audience: docItem.audience,
        location: docItem.location,
        title: docItem.title,
        caption: docItem.caption,
        hashtags: docItem.hashtags || [],
        slides,
        filter: 'original',
        aspectRatio: '4:5',
        template: 'none',
        taggedPeople: docItem.taggedHandles || [],
        music: docItem.music,
        allowComments: inter.allowCommentsOverride ?? (docItem.allowComments !== false),
        tripId: docItem.tripId,
        tripRoute: docItem.tripRoute,
        tripDays: docItem.tripDays,
        tripDistanceKm: docItem.tripDistanceKm,
        tripBudgetInr: docItem.tripBudgetInr,
        tripFlag: docItem.tripFlag,
        likesCount: docItem.likesCount + (inter.likedByMe ? 1 : 0),
        likedByMe: inter.likedByMe,
        bookmarked: inter.bookmarked,
        comments: inter.extraComments,
        createdAt: docItem.createdAt,
        isUserCreated: viewerUids.has(docItem.authorUid),
      })
    }

    return Array.from(itemsMap.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    )
  }, [posts, reels, sharedTrips, remoteSharedDocs, reelVideoUrls, postVideoUrls, canSeeAudience, viewerUids])

  const userStoryGroup = useMemo(
    () => storyGroups.find((g) => g.isUserGroup) || null,
    [storyGroups]
  )

  const otherStoryGroups = useMemo(() => {
    const others = storyGroups.filter((g) => {
      if (g.isUserGroup) return false
      const firstSlide = g.slides[0]
      if (!firstSlide) return false
      if (firstSlide.audience === 'Private') return false
      const inAllowed = Boolean(
        firstSlide.allowedFriendUids &&
          firstSlide.allowedFriendUids.some((uid) => viewerUids.has(uid))
      )
      return (
        inAllowed ||
        isAuthorFollowedOrFriend(
          {
            uid: firstSlide.authorId,
            username: g.authorHandle || firstSlide.authorHandle,
            groupId: g.groupId,
          },
          friendsList,
          followingList
        )
      )
    })
    const q = search.trim().toLowerCase()
    if (!q) return others
    return others.filter((g) => {
      const hay = [
        g.label,
        g.category,
        g.authorHandle,
        ...g.slides.map((s) => `${s.location || ''} ${s.caption || ''}`),
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [storyGroups, friendsList, followingList, search])

  const storyGroupByHandle = useMemo(() => {
    const map = new Map<string, TravelStoryGroup>()
    for (const g of storyGroups) {
      if (g.authorHandle) {
        map.set(g.authorHandle.toLowerCase(), g)
      }
    }
    return map
  }, [storyGroups])

  const unreadNotifsCount = useMemo(() => {
    const items = buildActivityNotifications({
      viewerUid: user?.uid || user?.id,
      viewerHandle,
      incomingInvites,
      sentAccepted: sentAcceptedInvites,
      readIds: notifReadIds,
      followers: followersList,
    })
    return items.filter((i) => !i.isRead).length
  }, [user?.uid, user?.id, viewerHandle, incomingInvites, sentAcceptedInvites, notifReadIds, followersList])

  const visibleFeedItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return unifiedFeedItems.filter((item) => {
      if (authorFilter && item.authorHandle !== authorFilter.handle) return false
      if (!q) return true
      const hay = [
        item.authorName,
        item.authorHandle,
        item.location,
        item.title,
        item.caption,
        item.tripRoute,
        item.blogCategory,
        ...(item.hashtags || []),
        ...(item.taggedPeople || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [unifiedFeedItems, search, authorFilter])

  // Determine the single centered / currently viewed feed card in the viewport
  const computeActiveFeedId = useCallback(() => {
    if (visibleFeedItems.length === 0) {
      setActiveFeedId(null)
      return
    }
    const viewportH = window.innerHeight || 800
    const targetY = viewportH * 0.45
    let bestId: string | null = null
    let bestScore = Number.POSITIVE_INFINITY

    for (const item of visibleFeedItems) {
      const el = cardRefs.current[item.id]
      if (!el) continue
      const rect = el.getBoundingClientRect()
      const visibleHeight = Math.min(rect.bottom, viewportH) - Math.max(rect.top, 56)
      if (visibleHeight <= 60) continue
      const centerY = (rect.top + rect.bottom) / 2
      const dist = Math.abs(centerY - targetY)
      if (dist < bestScore) {
        bestScore = dist
        bestId = item.id
      }
    }

    if (!bestId) {
      bestId = visibleFeedItems[0].id
    }
    setActiveFeedId((curr) => (curr === bestId ? curr : bestId))
  }, [visibleFeedItems])

  useEffect(() => {
    computeActiveFeedId()
    let rafId: number | null = null
    const schedule = () => {
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        computeActiveFeedId()
      })
    }
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule, { passive: true })
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [computeActiveFeedId])

  // Auto-play ONLY the currently viewed feed post's music, switching cleanly when scrolling to the next post
  useEffect(() => {
    const activeItem = activeFeedId
      ? visibleFeedItems.find((i) => i.id === activeFeedId) || null
      : null

    if (audioMuted || !activeItem?.music) {
      musicPlayer.stop()
      return
    }

    const current = musicPlayer.getState()
    if (
      current.trackId !== activeItem.music.id ||
      (current.status !== 'playing' && current.status !== 'loading')
    ) {
      void musicPlayer.play(activeItem.music)
    }
  }, [activeFeedId, visibleFeedItems, audioMuted])

  // If browser blocked audio before the user's first interaction, unlock & start active card music on first gesture
  useEffect(() => {
    if (audioMuted) return
    const activeItem = activeFeedId
      ? visibleFeedItems.find((i) => i.id === activeFeedId) || null
      : null
    if (!activeItem?.music) return

    const unlock = () => {
      const state = musicPlayer.getState()
      if (
        activeItem.music &&
        (state.status === 'error' ||
          state.status === 'idle' ||
          state.trackId !== activeItem.music.id)
      ) {
        void musicPlayer.play(activeItem.music)
      }
    }

    window.addEventListener('pointerdown', unlock, { once: true, passive: true })
    window.addEventListener('keydown', unlock, { once: true, passive: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [activeFeedId, visibleFeedItems, playback.status, audioMuted])

  const readingBlog = useMemo(
    () => (readingBlogId ? visibleFeedItems.find((p) => p.id === readingBlogId) || null : null),
    [visibleFeedItems, readingBlogId]
  )

  const lightboxItem = useMemo(
    () => (lightboxItemId ? visibleFeedItems.find((p) => p.id === lightboxItemId) || null : null),
    [visibleFeedItems, lightboxItemId]
  )

  const activeCommentsItem = useMemo(
    () =>
      openCommentsId
        ? unifiedFeedItems.find((p) => p.id === openCommentsId) || null
        : null,
    [unifiedFeedItems, openCommentsId]
  )

  useEffect(() => {
    if (!lightboxItem || lightboxTouchingRef.current) return
    const el = lightboxTrackRef.current
    if (!el || !el.clientWidth) return
    const slideIdx = Math.max(
      0,
      Math.min(carouselIdx[lightboxItem.id] || 0, Math.max(0, lightboxItem.slides.length - 1))
    )
    const targetLeft = slideIdx * el.clientWidth
    if (Math.abs(el.scrollLeft - targetLeft) > 8) {
      el.scrollTo({ left: targetLeft, behavior: 'smooth' })
    }
  }, [lightboxItem, carouselIdx])

  const handleToggleLike = (item: UnifiedHomeItem) => {
    if (item.source === 'local-post') {
      setPosts(togglePostLike(item.id))
    } else if (item.source === 'local-reel' && item.tripId) {
      setReels(toggleReelLike(item.tripId))
    } else if (item.source === 'local-trip') {
      setSharedTrips(toggleSharedCompletedTripLike(item.id))
    } else {
      void toggleRemoteSharedItemLike(item.id, item.likesCount).then(() =>
        setLocalInteractionTick((t) => t + 1)
      )
    }
  }

  const handleDoubleTapLike = (item: UnifiedHomeItem) => {
    if (item.likedByMe) return
    if (item.source === 'local-post') {
      setPosts(likePostById(item.id))
    } else if (item.source === 'local-reel' && item.tripId) {
      setReels(toggleReelLike(item.tripId))
    } else if (item.source === 'local-trip') {
      setSharedTrips(likeSharedCompletedTripById(item.id))
    } else {
      void toggleRemoteSharedItemLike(item.id, item.likesCount).then(() =>
        setLocalInteractionTick((t) => t + 1)
      )
    }
  }

  const handleToggleBookmark = (item: UnifiedHomeItem) => {
    if (item.source === 'local-post') {
      setPosts(togglePostBookmark(item.id))
    } else if (item.source === 'local-reel' && item.tripId) {
      setReels(toggleReelBookmark(item.tripId))
    } else if (item.source === 'local-trip') {
      setSharedTrips(toggleSharedCompletedTripBookmark(item.id))
    } else {
      toggleRemoteSharedItemBookmark(item.id)
      setLocalInteractionTick((t) => t + 1)
    }
    showToast(item.bookmarked ? 'Removed from Saved' : 'Saved to your collection')
  }

  const openCommentsSheetForItem = useCallback((item: UnifiedHomeItem) => {
    setOpenCommentsId(item.id)
    if (item.source === 'remote-shared') {
      setCommentsLoadingId(item.id)
      void fetchSharedFeedComments(item.id)
        .then(() => setLocalInteractionTick((t) => t + 1))
        .finally(() =>
          setCommentsLoadingId((curr) => (curr === item.id ? null : curr))
        )
    }
  }, [])

  const isCurrentUserItemOwner = useCallback(
    (item: UnifiedHomeItem) =>
      viewerUids.has(item.authorId) ||
      (!item.authorId && item.authorHandle.toLowerCase() === viewerHandle.toLowerCase()),
    [viewerUids, viewerHandle]
  )

  const handleAddComment = (
    item: UnifiedHomeItem,
    text: string,
    replyToHandle?: string
  ) => {
    if (!text.trim() || !item.allowComments) return
    const opts = {
      authorUid: user?.uid || user?.id,
      authorAvatar: viewerAvatar,
      replyToHandle,
    }
    if (item.source === 'local-post') {
      setPosts(addPostComment(item.id, viewerName, viewerHandle, text, opts))
    } else if (item.source === 'local-reel' && item.tripId) {
      setReels(addReelComment(item.tripId, viewerName, viewerHandle, text, opts))
    } else if (item.source === 'local-trip') {
      setSharedTrips(addSharedCompletedTripComment(item.id, viewerName, viewerHandle, text, opts))
    } else {
      addRemoteSharedItemComment(item.id, viewerName, viewerHandle, text, opts)
      setLocalInteractionTick((t) => t + 1)
    }
    setCommentDrafts((prev) => ({ ...prev, [item.id]: '' }))
  }

  const handleToggleCommentLike = (
    item: UnifiedHomeItem,
    commentId: string,
    currentLikes: number
  ) => {
    if (item.source === 'local-post') {
      setPosts(togglePostCommentLike(item.id, commentId))
    } else if (item.source === 'local-reel' && item.tripId) {
      setReels(toggleReelCommentLike(item.tripId, commentId))
    } else if (item.source === 'local-trip') {
      setSharedTrips(toggleSharedCompletedTripCommentLike(item.id, commentId))
    } else {
      toggleRemoteSharedCommentLike(item.id, commentId, currentLikes)
      setLocalInteractionTick((t) => t + 1)
    }
  }

  const handleDeleteComment = (item: UnifiedHomeItem, commentId: string) => {
    if (item.source === 'local-post') {
      setPosts(deletePostComment(item.id, commentId))
    } else if (item.source === 'local-reel' && item.tripId) {
      setReels(deleteReelComment(item.tripId, commentId))
    } else if (item.source === 'local-trip') {
      setSharedTrips(deleteSharedCompletedTripComment(item.id, commentId))
    } else {
      deleteRemoteSharedComment(item.id, commentId)
      setLocalInteractionTick((t) => t + 1)
    }
    showToast('Comment deleted')
  }

  const handleToggleAllowComments = (item: UnifiedHomeItem) => {
    const nextAllow = !item.allowComments
    if (item.source === 'local-post') {
      setPosts(togglePostAllowComments(item.id))
    } else if (item.source === 'local-reel' && item.tripId) {
      setReels(toggleReelAllowComments(item.tripId))
    } else if (item.source === 'local-trip') {
      setSharedTrips(toggleSharedCompletedTripAllowComments(item.id))
    } else {
      toggleRemoteSharedAllowComments(item.id, nextAllow)
      setLocalInteractionTick((t) => t + 1)
    }
    showToast(nextAllow ? 'Commenting turned on' : 'Commenting turned off')
  }

  const handleShareItem = async (item: UnifiedHomeItem) => {
    const summary = `${item.title || item.location}: ${item.caption}`
    try {
      if (navigator.share) {
        await navigator.share({ title: 'TravelMate', text: summary })
        return
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary)
        setCopiedId(item.id)
        showToast('Copied to clipboard')
        setTimeout(() => setCopiedId((curr) => (curr === item.id ? null : curr)), 1800)
      }
    } catch {}
  }

  const openStoryGroup = useCallback(
    (groupId: string) => {
      musicPlayer.stop()
      nav(`/stories/${encodeURIComponent(groupId)}`, {
        state: { from: '/home' },
      })
    },
    [nav]
  )

  const openCreateStory = useCallback(() => {
    musicPlayer.stop()
    nav('/stories/create', {
      state: { from: '/home' },
    })
  }, [nav])

  const openAuthorProfile = useCallback(
    (item: UnifiedHomeItem) => {
      musicPlayer.stop()
      if (isCurrentUserItemOwner(item)) {
        nav('/profile')
        return
      }
      const cleanTargetId = item.authorId || item.authorHandle.replace(/^@/, '')
      nav(`/user/${encodeURIComponent(cleanTargetId)}`, {
        state: {
          author: {
            uid: item.authorId,
            fullName: item.authorName,
            username: item.authorHandle,
            avatarUrl: item.authorAvatar,
            location: item.location,
          },
          from: '/home',
        },
      })
    },
    [isCurrentUserItemOwner, nav]
  )

  const navigateToTrip = useCallback(
    (tripId: string, item?: UnifiedHomeItem) => {
      musicPlayer.stop()
      const isOtherPerson = item
        ? !viewerUids.has(item.authorId) &&
          item.authorHandle.toLowerCase() !== viewerHandle.toLowerCase()
        : false

      if (item && isOtherPerson) {
        nav(`/trip/${encodeURIComponent(tripId)}`, {
          state: {
            fromHome: true,
            fromPath: '/home',
            isVisitorView: true,
            visitorAuthor: {
              uid: item.authorId,
              name: item.authorName,
              handle: item.authorHandle,
              avatar: item.authorAvatar,
              sharedAt: item.createdAt,
            },
            visitedTrip: {
              id: tripId,
              title: item.title || item.location,
              destination: item.location,
              routeSummary: item.tripRoute || item.location,
              daysCount: item.tripDays,
              totalDistanceKm: item.tripDistanceKm,
              totalBudgetInr: item.tripBudgetInr,
              flag: item.tripFlag,
              coverImage: item.slides[0]?.url,
              photos: item.slides.map((s) => s.url),
              description: item.caption,
              tags: item.hashtags,
            },
          },
        })
        return
      }

      nav(`/trip/${encodeURIComponent(tripId)}`, {
        state: { fromHome: true, fromPath: '/home' },
      })
    },
    [nav, viewerUids, viewerHandle]
  )

  const handleLocationClick = (location: string, item?: UnifiedHomeItem) => {
    if (item?.itemType === 'completed_trip' && item.tripId) {
      navigateToTrip(item.tripId, item)
      return
    }
    const matchedTrip = findTripRegistryMeta(location)
    if (matchedTrip) {
      navigateToTrip(matchedTrip.id, item)
      return
    }
    if (item?.tripId) {
      navigateToTrip(item.tripId, item)
      return
    }
    const cityOnly = location.split(',')[0].trim()
    setSearch((curr) => (curr.toLowerCase() === cityOnly.toLowerCase() ? '' : cityOnly))
  }

  const scrollStoriesTray = (dir: 'left' | 'right') => {
    const el = storyTrayRef.current
    if (!el) return
    const delta = Math.max(220, Math.round(el.clientWidth * 0.7))
    el.scrollBy({ left: dir === 'left' ? -delta : delta, behavior: 'smooth' })
  }

  const hasActiveFilter = Boolean(search.trim() || authorFilter)

  return (
    <div className="pb-24 bg-[#F8FAFF] dark:bg-slate-950 text-slate-900 dark:text-slate-100 min-h-screen">
      {/* Inline Toast Feedback */}
      {toastMsg && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[1070] px-4 py-2 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold shadow-lg pointer-events-none">
          {toastMsg}
        </div>
      )}

      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-[#E6EAF2] dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2 cursor-pointer shrink-0"
          >
            <img
              src={OFFICIAL_MARK_URL}
              alt="TravelMate"
              className="w-9 h-9 object-contain drop-shadow-[0_2px_8px_rgba(0,114,255,0.24)] shrink-0"
            />
            <span className="text-[19px] font-extrabold tracking-tight leading-none">
              <span className="text-[#0A192F] dark:text-white">Travel</span>
              <span className="text-[#007BFF]">Mate</span>
            </span>
          </button>

          {/* Direct Full-Screen Search Bar */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => nav('/search', { state: { initialQuery: search } })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                nav('/search', { state: { initialQuery: search } })
              }
            }}
            aria-label="Search"
            className="hidden sm:flex flex-1 max-w-md h-10 px-3.5 rounded-xl bg-[#EFEFEF] dark:bg-slate-800 border border-transparent hover:border-[#0072FF] items-center gap-2.5 text-sm cursor-pointer transition-colors"
          >
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <span
              className={`flex-1 truncate ${
                search.trim()
                  ? 'text-slate-900 dark:text-white font-medium'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            >
              {search.trim() || 'Search'}
            </span>
            {search.trim() && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setSearch('')
                }}
                aria-label="Clear search"
                className="w-6 h-6 rounded-full hover:bg-slate-200/80 dark:hover:bg-slate-700 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => nav('/search', { state: { initialQuery: search } })}
              aria-label="Search"
              className="sm:hidden w-10 h-10 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => nav('/notifications', { state: { from: '/home' } })}
              aria-label="Notifications"
              className="relative w-10 h-10 rounded-xl border bg-[#F8FAFF] dark:bg-slate-800 border-[#E6EAF2] dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0072FF] flex items-center justify-center cursor-pointer transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow-sm tabular-nums">
                  {unreadNotifsCount > 9 ? '9+' : unreadNotifsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => nav('/messages')}
              aria-label="Messages"
              className="relative w-10 h-10 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer hover:border-[#0072FF]"
            >
              <MessageCircle className="w-4 h-4" />
              {unreadMessagesCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#0072FF] text-white text-[10px] font-extrabold flex items-center justify-center shadow-sm tabular-nums">
                  {unreadMessagesCount > 9 ? '9+' : unreadMessagesCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Grid: Instagram Center Feed + Desktop Companion Rail */}
      <div className="max-w-6xl mx-auto px-4 pt-3 sm:pt-5 lg:flex lg:items-start lg:gap-8">
        <div className="flex-1 min-w-0 max-w-[630px] mx-auto w-full space-y-4">
          {/* Instagram Stories Tray (Reverse-Engineered Layout, Proportions & Rings) */}
          <section
            aria-label="Stories"
            className="relative bg-white dark:bg-slate-950 sm:dark:bg-slate-900 sm:rounded-xl -mx-4 sm:mx-0 px-3 sm:px-4 py-3.5 border-b sm:border border-[#DBDBDB] dark:border-slate-800 group/tray"
          >
            {otherStoryGroups.length > 0 && (
              <button
                type="button"
                onClick={() => scrollStoriesTray('left')}
                aria-label="Previous stories"
                className="hidden sm:flex opacity-0 group-hover/tray:opacity-100 transition-opacity absolute left-3 top-[46px] z-10 w-6 h-6 rounded-full bg-white/95 dark:bg-slate-800 border border-black/10 dark:border-slate-700 shadow-md items-center justify-center text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            )}

            <div
              ref={storyTrayRef}
              className="flex gap-3.5 sm:gap-4 overflow-x-auto no-scrollbar snap-x scroll-smooth"
            >
              {/* Your story (Exact Instagram avatar + bottom-right #0095F6 '+' badge) */}
              <div className="relative flex flex-col items-center shrink-0 snap-start w-[74px]">
                <button
                  type="button"
                  onClick={() => {
                    if (userStoryGroup) {
                      openStoryGroup(userStoryGroup.groupId)
                    } else {
                      openCreateStory()
                    }
                  }}
                  className="flex flex-col items-center cursor-pointer group active:scale-95 transition-transform duration-150"
                >
                  <div className="relative w-[70px] h-[70px]">
                    <div
                      className={`w-full h-full rounded-full ${
                        userStoryGroup
                          ? userStoryGroup.hasUnseen
                            ? 'p-[2.5px] bg-[conic-gradient(from_210deg,#833AB4_0deg,#C13584_75deg,#E1306C_135deg,#FD1D1D_195deg,#F77737_255deg,#FCAF45_315deg,#833AB4_360deg)]'
                            : 'p-[1.5px] bg-[#DBDBDB] dark:bg-slate-700'
                          : 'p-[2.5px] bg-transparent'
                      }`}
                    >
                      <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-slate-950 sm:dark:bg-slate-900 p-[2.5px]">
                        <img
                          src={
                            viewerAvatar ||
                            userStoryGroup?.avatar ||
                            DESTINATION_COVERS.defaultMountain
                          }
                          alt="Your story"
                          referrerPolicy="no-referrer"
                          className="w-full h-full rounded-full object-cover border border-black/10 dark:border-white/10"
                        />
                      </div>
                    </div>

                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation()
                        openCreateStory()
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          e.stopPropagation()
                          openCreateStory()
                        }
                      }}
                      aria-label="Add to your story"
                      title="Add to your story"
                      className="absolute bottom-0 right-0 w-[22px] h-[22px] rounded-full bg-[#0095F6] text-white border-[2.5px] border-white dark:border-slate-950 sm:dark:border-slate-900 flex items-center justify-center shadow-xs cursor-pointer hover:brightness-110"
                    >
                      <Plus className="w-3 h-3 stroke-[3]" />
                    </span>
                  </div>
                  <span className="text-[11.5px] leading-[15px] tracking-[0.01em] mt-1.5 text-[#262626] dark:text-slate-200 max-w-[74px] truncate text-center">
                    Your story
                  </span>
                </button>
              </div>

              {/* Traveler Story Rings */}
              {otherStoryGroups.map((group) => (
                <button
                  key={group.groupId}
                  type="button"
                  onClick={() => openStoryGroup(group.groupId)}
                  className="flex flex-col items-center shrink-0 snap-start w-[74px] cursor-pointer group active:scale-95 transition-transform duration-150"
                >
                  <div
                    className={`w-[70px] h-[70px] rounded-full ${
                      group.hasUnseen
                        ? 'p-[2.5px] bg-[conic-gradient(from_210deg,#833AB4_0deg,#C13584_75deg,#E1306C_135deg,#FD1D1D_195deg,#F77737_255deg,#FCAF45_315deg,#833AB4_360deg)]'
                        : 'p-[1.5px] bg-[#DBDBDB] dark:bg-slate-700'
                    }`}
                  >
                    <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-slate-950 sm:dark:bg-slate-900 p-[2.5px]">
                      <img
                        src={group.avatar}
                        alt={group.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full rounded-full object-cover border border-black/10 dark:border-white/10"
                      />
                    </div>
                  </div>
                  <span
                    className={`text-[11.5px] leading-[15px] tracking-[0.01em] mt-1.5 max-w-[74px] truncate text-center ${
                      group.hasUnseen
                        ? 'text-[#262626] dark:text-slate-100 font-normal'
                        : 'text-[#737373] dark:text-slate-400 font-normal'
                    }`}
                  >
                    {group.label}
                  </span>
                </button>
              ))}
            </div>

            {otherStoryGroups.length > 0 && (
              <button
                type="button"
                onClick={() => scrollStoriesTray('right')}
                aria-label="More stories"
                className="hidden sm:flex opacity-0 group-hover/tray:opacity-100 transition-opacity absolute right-3 top-[46px] z-10 w-6 h-6 rounded-full bg-white/95 dark:bg-slate-800 border border-black/10 dark:border-slate-700 shadow-md items-center justify-center text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </section>

          {/* Active Search / Traveler Filter Notice */}
          {hasActiveFilter && (
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-blue-50 dark:bg-blue-950/35 border border-blue-200 dark:border-blue-800 text-xs">
              <div className="flex items-center gap-2 flex-wrap text-slate-700 dark:text-slate-200">
                <span className="font-semibold text-[#0072FF]">Filtered by</span>
                {authorFilter && (
                  <button
                    type="button"
                    onClick={() => setAuthorFilter(null)}
                    className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-white hover:text-[#0072FF] cursor-pointer"
                  >
                    <span>{authorFilter.name}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {search.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-white hover:text-[#0072FF] cursor-pointer"
                  >
                    <span>“{search.trim()}”</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setSearch('')
                  setAuthorFilter(null)
                }}
                className="text-[#0072FF] font-bold shrink-0 cursor-pointer hover:underline"
              >
                Reset
              </button>
            </div>
          )}

          {/* Unified Shared Feed: Posts, Reels & Completed Trips (Public + Friends) */}
          {visibleFeedItems.length === 0 ? (
            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-8 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F0F7FF] dark:bg-slate-800 flex items-center justify-center text-[#0072FF]">
                <Compass className="w-6 h-6" />
              </div>
              <p className="text-base font-bold text-slate-900 dark:text-white">
                {hasActiveFilter
                  ? 'No posts, reels, or completed trips match your search.'
                  : 'Your feed is clear'}
              </p>
              {!hasActiveFilter && (
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
                  Follow travelers or add friends to see their stories, posts, and completed trips here.
                </p>
              )}
              <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
                {hasActiveFilter ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('')
                      setAuthorFilter(null)
                    }}
                    className="min-h-[42px] px-5 rounded-xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
                  >
                    Clear Search
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => nav('/search')}
                      className="min-h-[42px] px-5 rounded-xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
                    >
                      Find Travelers
                    </button>
                    <button
                      type="button"
                      onClick={() => nav('/create/post')}
                      className="min-h-[42px] px-5 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
                    >
                      Share First Post
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4 sm:space-y-5">
              {visibleFeedItems.map((item) => {
                const slides =
                  item.slides.length > 0
                    ? item.slides
                    : [{ type: 'image' as const, url: DESTINATION_COVERS.defaultMountain }]
                const currentSlide = Math.max(
                  0,
                  Math.min(carouselIdx[item.id] || 0, slides.length - 1)
                )
                const matchingStory = item.authorHandle
                  ? storyGroupByHandle.get(item.authorHandle.toLowerCase())
                  : undefined
                const matchedTrip = item.tripId
                  ? { id: item.tripId, title: item.title || item.location }
                  : findTripRegistryMeta(item.location)
                const isCaptionExpanded = Boolean(expandedCaptions[item.id])
                const shouldTruncateCaption = item.caption.length > 125 && !isCaptionExpanded
                const isCardActive = activeFeedId === item.id
                const isAudioCurrent = Boolean(
                  item.music && playback.trackId === item.music.id && isCardActive
                )
                const isAudioPlaying = isAudioCurrent && playback.status === 'playing'
                const isAudioLoading = isAudioCurrent && playback.status === 'loading'
                const commentsCount = item.comments?.length || 0
                const isOwner = isCurrentUserItemOwner(item)
                const previewComments = (item.comments || []).slice(-2)

                return (
                  <article
                    key={item.id}
                    ref={(el) => {
                      cardRefs.current[item.id] = el
                    }}
                    data-feed-id={item.id}
                    className="bg-white dark:bg-slate-900 -mx-4 sm:mx-0 sm:rounded-3xl border-y sm:border border-[#E6EAF2] dark:border-slate-800 overflow-hidden"
                  >
                    {/* Clean Instagram Post Header (No Taglines or Extra Info Boxes) */}
                    <div className="px-4 py-3 flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (matchingStory) {
                            openStoryGroup(matchingStory.groupId)
                          } else {
                            openAuthorProfile(item)
                          }
                        }}
                        title={
                          matchingStory
                            ? `View ${item.authorName}'s story`
                            : `View ${item.authorName}'s profile`
                        }
                        className="shrink-0 cursor-pointer"
                      >
                        <div
                          className={`w-10 h-10 rounded-full ${
                            matchingStory
                              ? matchingStory.hasUnseen
                                ? 'p-[2px] bg-[conic-gradient(from_210deg,#833AB4_0deg,#C13584_75deg,#E1306C_135deg,#FD1D1D_195deg,#F77737_255deg,#FCAF45_315deg,#833AB4_360deg)]'
                                : 'p-[1.5px] bg-[#DBDBDB] dark:bg-slate-700'
                              : ''
                          }`}
                        >
                          <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-slate-900 p-[1.5px]">
                            {item.authorAvatar ? (
                              <img
                                src={item.authorAvatar}
                                alt={item.authorName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full rounded-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] flex items-center justify-center text-white text-[11px] font-bold">
                                {item.authorName
                                  .split(' ')
                                  .map((w) => w[0])
                                  .join('')
                                  .slice(0, 2)
                                  .toUpperCase()}
                              </div>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openAuthorProfile(item)}
                            className="text-sm font-bold text-slate-900 dark:text-white truncate hover:text-[#0072FF] cursor-pointer"
                          >
                            {item.authorName}
                          </button>
                          <span className="text-xs text-slate-400 shrink-0">·</span>
                          <span className="text-xs text-slate-400 shrink-0 tabular-nums">
                            {formatInstagramShortTime(item.createdAt)}
                          </span>
                        </div>

                        {item.location && (
                          <button
                            type="button"
                            onClick={() => handleLocationClick(item.location, item)}
                            className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 truncate hover:text-[#0072FF] cursor-pointer max-w-full"
                          >
                            <span className="truncate">{item.location}</span>
                          </button>
                        )}
                      </div>

                      {/* Overflow Menu */}
                      <div className="relative shrink-0" data-post-menu>
                        <button
                          type="button"
                          onClick={() =>
                            setPostMenuId((curr) => (curr === item.id ? null : item.id))
                          }
                          aria-label="Options"
                          className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400 cursor-pointer"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {postMenuId === item.id && (
                          <div className="absolute right-0 mt-1 w-52 rounded-2xl bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 shadow-xl py-1.5 z-30">
                            {item.itemType === 'reel' && item.tripId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPostMenuId(null)
                                  nav(`/reels/${item.tripId}`)
                                }}
                                className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-[#F8FAFF] dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                              >
                                <Film className="w-3.5 h-3.5 text-rose-500" />
                                <span>Watch full screen Reel</span>
                              </button>
                            )}
                            {matchedTrip && item.itemType !== 'reel' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPostMenuId(null)
                                  navigateToTrip(matchedTrip.id, item)
                                }}
                                className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-[#F8FAFF] dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                              >
                                <Compass className="w-3.5 h-3.5 text-[#0072FF]" />
                                <span>
                                  {!viewerUids.has(item.authorId) &&
                                  item.authorHandle.toLowerCase() !== viewerHandle.toLowerCase()
                                    ? `Visit ${item.authorName.split(' ')[0]}'s Trip`
                                    : 'View Trip'}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setPostMenuId(null)
                                setAuthorFilter((curr) =>
                                  curr?.handle === item.authorHandle
                                    ? null
                                    : { name: item.authorName, handle: item.authorHandle }
                                )
                              }}
                              className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-[#F8FAFF] dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                            >
                              <Search className="w-3.5 h-3.5 text-slate-500" />
                              <span>
                                {authorFilter?.handle === item.authorHandle
                                  ? 'Show all travelers'
                                  : `See ${item.authorName.split(' ')[0]}'s posts`}
                              </span>
                            </button>
                            {slides[currentSlide]?.type === 'image' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPostMenuId(null)
                                  void downloadFilteredImage(
                                    slides[currentSlide].url,
                                    FILTER_CSS[item.filter || 'original']?.css || 'none',
                                    `travelmate-${item.id}.jpg`
                                  )
                                  showToast('Downloading photo...')
                                }}
                                className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-[#F8FAFF] dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5 text-slate-500" />
                                <span>Save photo slide</span>
                              </button>
                            )}
                            {isOwner && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPostMenuId(null)
                                  handleToggleAllowComments(item)
                                }}
                                className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-[#F8FAFF] dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                              >
                                {item.allowComments ? (
                                  <>
                                    <Lock className="w-3.5 h-3.5 text-slate-500" />
                                    <span>Turn off commenting</span>
                                  </>
                                ) : (
                                  <>
                                    <Unlock className="w-3.5 h-3.5 text-[#0072FF]" />
                                    <span>Turn on commenting</span>
                                  </>
                                )}
                              </button>
                            )}
                            {!isOwner && item.authorId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPostMenuId(null)
                                  setReportTarget({
                                    targetType: item.itemType === 'reel' ? 'reel' : 'post',
                                    targetId: item.id,
                                    targetUid: item.authorId,
                                    displayLabel: item.title || `${item.authorHandle || item.authorName}'s ${item.itemType === 'reel' ? 'reel' : 'post'}`,
                                  })
                                }}
                                className="w-full px-3.5 py-2 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2 cursor-pointer"
                              >
                                <Flag className="w-3.5 h-3.5" />
                                <span>{item.itemType === 'reel' ? 'Report reel' : 'Report post'}</span>
                              </button>
                            )}
                            {item.isUserCreated &&
                              (item.source === 'local-post' || item.source === 'local-reel') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPostMenuId(null)
                                    if (readingBlogId === item.id) setReadingBlogId(null)
                                    if (lightboxItemId === item.id) setLightboxItemId(null)
                                    if (item.source === 'local-post') {
                                      setPosts(deleteFeedPost(item.id))
                                    } else if (item.tripId) {
                                      setReels(deleteReel(item.tripId))
                                    }
                                    showToast('Deleted')
                                  }}
                                  className="w-full px-3.5 py-2 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete</span>
                                </button>
                              )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Multi-Media Carousel (Right-Hand Side Next Navigation, Finger Swipe) */}
                    <InstagramMediaCarousel
                      mediaItems={slides}
                      alt={item.title || item.location}
                      activeIndex={currentSlide}
                      onIndexChange={(idx) =>
                        setCarouselIdx((prev) => ({ ...prev, [item.id]: idx }))
                      }
                      aspectRatio={item.aspectRatio}
                      filter={item.filter}
                      template={item.template}
                      textOverlay={item.textOverlay}
                      stickerOverlay={item.stickerOverlay}
                      taggedPeople={item.taggedPeople}
                      music={item.music}
                      isCardActive={isCardActive}
                      isAudioPlaying={isAudioPlaying}
                      isAudioLoading={isAudioLoading}
                      isAudioMuted={audioMuted}
                      onToggleAudio={
                        item.music
                          ? () => {
                              setActiveFeedId(item.id)
                              if (isAudioPlaying && !audioMuted) {
                                setAudioMuted(true)
                                musicPlayer.stop()
                              } else {
                                setAudioMuted(false)
                                void musicPlayer.play(item.music!)
                              }
                            }
                          : undefined
                      }
                      onDoubleTapLike={() => handleDoubleTapLike(item)}
                      onOpenLightbox={() => {
                        if (item.itemType === 'reel' && item.tripId) {
                          nav(`/reels/${item.tripId}`)
                        } else {
                          setLightboxItemId(item.id)
                        }
                      }}
                      onTagClick={(person) => {
                        const cleanHandle = person.replace(/^@+/, '').trim()
                        if (!cleanHandle) return
                        musicPlayer.stop()
                        nav(`/user/${encodeURIComponent(cleanHandle)}`, {
                          state: {
                            author: { username: cleanHandle },
                            from: '/home',
                          },
                        })
                      }}
                    />

                    {/* Action Bar with Centered Slide Dots */}
                    <div className="px-4 pt-2.5 pb-1 relative flex items-center justify-between">
                      <div className="flex items-center gap-3.5">
                        <button
                          type="button"
                          onClick={() => handleToggleLike(item)}
                          aria-label={item.likedByMe ? 'Unlike' : 'Like'}
                          className={`min-h-[38px] min-w-[32px] flex items-center justify-center cursor-pointer transition-transform active:scale-125 ${
                            item.likedByMe
                              ? 'text-rose-500'
                              : 'text-slate-800 dark:text-slate-100 hover:text-slate-500'
                          }`}
                        >
                          <Heart
                            className={`w-[22px] h-[22px] ${item.likedByMe ? 'fill-rose-500' : ''}`}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => openCommentsSheetForItem(item)}
                          aria-label={
                            item.allowComments
                              ? `Comments (${commentsCount})`
                              : 'Comments turned off'
                          }
                          className={`min-h-[38px] min-w-[32px] flex items-center gap-1.5 justify-center hover:text-[#0072FF] cursor-pointer ${
                            item.allowComments
                              ? 'text-slate-800 dark:text-slate-100'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          <MessageCircle className="w-[22px] h-[22px]" />
                          {commentsCount > 0 && (
                            <span className="text-xs font-semibold tabular-nums">
                              {commentsCount}
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleShareItem(item)}
                          aria-label="Share"
                          className="min-h-[38px] min-w-[32px] flex items-center justify-center text-slate-800 dark:text-slate-100 hover:text-slate-500 cursor-pointer"
                        >
                          <Share2 className="w-[21px] h-[21px]" />
                        </button>
                      </div>

                      {slides.length > 1 && (
                        <div className="absolute left-1/2 -translate-x-1/2">
                          <CarouselDots
                            count={slides.length}
                            active={currentSlide}
                            onSelect={(idx) =>
                              setCarouselIdx((prev) => ({ ...prev, [item.id]: idx }))
                            }
                          />
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => handleToggleBookmark(item)}
                        aria-label={item.bookmarked ? 'Remove bookmark' : 'Save'}
                        className={`min-h-[38px] min-w-[32px] flex items-center justify-center cursor-pointer ${
                          item.bookmarked
                            ? 'text-[#0072FF]'
                            : 'text-slate-800 dark:text-slate-100 hover:text-slate-500'
                        }`}
                      >
                        <Bookmark
                          className={`w-[22px] h-[22px] ${item.bookmarked ? 'fill-[#0072FF]' : ''}`}
                        />
                      </button>
                    </div>

                    {/* Likes, Caption, Tags & Comments */}
                    <div className="px-4 pb-3.5 space-y-1.5">
                      <div className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                        {item.likesCount.toLocaleString()} {item.likesCount === 1 ? 'like' : 'likes'}
                      </div>

                      {(item.itemType === 'post' && item.postKind === 'blog' && item.title) ||
                      (item.itemType === 'reel' && item.title) ? (
                        <h3 className="text-[15px] font-bold leading-snug text-slate-900 dark:text-white pt-0.5">
                          {item.title}
                        </h3>
                      ) : null}

                      <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                        <button
                          type="button"
                          onClick={() => openAuthorProfile(item)}
                          className="font-bold mr-1.5 hover:text-[#0072FF] cursor-pointer"
                        >
                          {item.authorHandle.replace(/^@/, '')}
                        </button>
                        <span>
                          {shouldTruncateCaption
                            ? `${item.caption.slice(0, 125).trimEnd()}… `
                            : `${item.caption} `}
                        </span>
                        {shouldTruncateCaption && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCaptions((prev) => ({ ...prev, [item.id]: true }))
                            }
                            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 font-medium cursor-pointer"
                          >
                            more
                          </button>
                        )}
                      </p>

                      {item.itemType === 'completed_trip' && matchedTrip && (
                        <div>
                          <button
                            type="button"
                            onClick={() => navigateToTrip(matchedTrip.id, item)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#0072FF] hover:underline cursor-pointer"
                          >
                            <span>
                              {!viewerUids.has(item.authorId) &&
                              item.authorHandle.toLowerCase() !== viewerHandle.toLowerCase()
                                ? `Visit ${item.authorName.split(' ')[0]}'s trip`
                                : 'Open trip'}
                            </span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      {item.itemType === 'post' && item.postKind === 'blog' && (
                        <div className="pt-0.5">
                          <button
                            type="button"
                            onClick={() => setReadingBlogId(item.id)}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0072FF] hover:underline cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                            <span>
                              Read Full Story · {item.readMinutes || 3} min (
                              {item.blogSections?.length || 1} chapters)
                            </span>
                          </button>
                        </div>
                      )}

                      {item.hashtags?.length > 0 && (
                        <div className="text-xs font-medium flex flex-wrap gap-x-2 gap-y-0.5">
                          {item.hashtags.map((tag) => {
                            const isTagActive = search.trim().toLowerCase() === tag.toLowerCase()
                            return (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => setSearch(isTagActive ? '' : tag)}
                                className={`cursor-pointer ${
                                  isTagActive
                                    ? 'text-slate-900 dark:text-white font-bold underline'
                                    : 'text-[#0072FF] dark:text-sky-400 hover:underline'
                                }`}
                              >
                                {tag}
                              </button>
                            )
                          })}
                        </div>
                      )}

                      {item.linkUrl && (
                        <div>
                          <a
                            href={item.linkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-[#0072FF] font-semibold hover:underline"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Open travel guide</span>
                          </a>
                        </div>
                      )}

                      {/* Interactive Comment Cards & Inline Composer */}
                      <div className="pt-1 space-y-2">
                        {commentsCount > 0 ? (
                          <button
                            type="button"
                            onClick={() => openCommentsSheetForItem(item)}
                            className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#0072FF] cursor-pointer block"
                          >
                            View {commentsCount === 1 ? '1 comment' : `all ${commentsCount} comments`}
                          </button>
                        ) : item.allowComments ? (
                          <button
                            type="button"
                            onClick={() => openCommentsSheetForItem(item)}
                            className="text-xs font-medium text-slate-400 hover:text-[#0072FF] cursor-pointer block"
                          >
                            Add a comment or reaction
                          </button>
                        ) : null}

                        {previewComments.length > 0 && (
                          <div className="space-y-1.5">
                            {previewComments.map((c) => (
                              <div
                                key={c.id}
                                className="rounded-xl bg-[#F8FAFF] dark:bg-slate-800/55 border border-[#E6EAF2] dark:border-slate-800 px-2.5 py-1.5 flex items-center justify-between gap-2"
                              >
                                <button
                                  type="button"
                                  onClick={() => openCommentsSheetForItem(item)}
                                  className="min-w-0 flex-1 text-left text-xs text-slate-700 dark:text-slate-200 truncate cursor-pointer"
                                >
                                  <span className="font-bold text-slate-900 dark:text-white mr-1.5">
                                    {c.authorHandle.replace(/^@/, '') || c.authorName}
                                  </span>
                                  {c.replyToHandle && (
                                    <span className="text-[#0072FF] dark:text-sky-400 font-medium mr-1">
                                      @{c.replyToHandle.replace(/^@/, '')}
                                    </span>
                                  )}
                                  <span>{c.text}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleToggleCommentLike(item, c.id, c.likesCount || 0)
                                  }
                                  aria-label={c.likedByMe ? 'Unlike comment' : 'Like comment'}
                                  className={`shrink-0 min-w-[28px] min-h-[28px] flex items-center justify-center gap-1 rounded-lg transition-transform active:scale-125 cursor-pointer ${
                                    c.likedByMe
                                      ? 'text-rose-500'
                                      : 'text-slate-400 hover:text-rose-500'
                                  }`}
                                >
                                  <Heart
                                    className={`w-3.5 h-3.5 ${c.likedByMe ? 'fill-rose-500' : ''}`}
                                  />
                                  {(c.likesCount || 0) > 0 && (
                                    <span className="text-[10px] font-semibold tabular-nums">
                                      {c.likesCount}
                                    </span>
                                  )}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {item.allowComments ? (
                          <div className="flex items-center gap-2 pt-0.5">
                            {viewerAvatar ? (
                              <img
                                src={viewerAvatar}
                                alt={viewerName}
                                referrerPolicy="no-referrer"
                                className="w-7 h-7 rounded-full object-cover shrink-0 border border-black/10 dark:border-white/10"
                              />
                            ) : (
                              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] flex items-center justify-center text-white text-[10px] font-bold shrink-0">
                                {viewerName.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <input
                              value={commentDrafts[item.id] || ''}
                              onChange={(e) =>
                                setCommentDrafts((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  handleAddComment(item, commentDrafts[item.id] || '')
                                }
                              }}
                              placeholder="Add a comment..."
                              maxLength={500}
                              className="flex-1 min-h-[38px] px-3 rounded-full bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs outline-none focus:border-[#0072FF]"
                            />
                            {(commentDrafts[item.id] || '').trim() && (
                              <button
                                type="button"
                                onClick={() => handleAddComment(item, commentDrafts[item.id] || '')}
                                className="min-h-[38px] px-3.5 rounded-full bg-[#0072FF] text-white text-xs font-bold cursor-pointer shrink-0"
                              >
                                Post
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 pt-0.5">
                            <span className="inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" />
                              <span>Commenting is turned off</span>
                            </span>
                            {isOwner && (
                              <button
                                type="button"
                                onClick={() => handleToggleAllowComments(item)}
                                className="text-[#0072FF] font-semibold hover:underline cursor-pointer"
                              >
                                Turn on
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>

        {/* Desktop Companion Rail */}
        <aside className="hidden lg:block w-[300px] shrink-0 sticky top-20 space-y-4">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-4 flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (userStoryGroup) {
                  openStoryGroup(userStoryGroup.groupId)
                } else {
                  openCreateStory()
                }
              }}
              className="shrink-0 cursor-pointer"
            >
              <div
                className={`w-12 h-12 rounded-full ${
                  userStoryGroup?.hasUnseen
                    ? 'p-[2px] bg-[conic-gradient(from_210deg,#833AB4_0deg,#C13584_75deg,#E1306C_135deg,#FD1D1D_195deg,#F77737_255deg,#FCAF45_315deg,#833AB4_360deg)]'
                    : 'p-[1.5px] bg-[#DBDBDB] dark:bg-slate-700'
                }`}
              >
                <img
                  src={viewerAvatar || DESTINATION_COVERS.defaultMountain}
                  alt={viewerName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-cover border-2 border-white dark:border-slate-900"
                />
              </div>
            </button>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold truncate text-slate-900 dark:text-white">
                {viewerName}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {viewerHandle}
              </div>
            </div>
            <button
              type="button"
              onClick={openCreateStory}
              className="text-xs font-bold text-[#0095F6] hover:underline shrink-0 cursor-pointer"
            >
              + Story
            </button>
          </div>

          {/* Friends Circle Quick Card */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Friends Circle
              </h2>
              <button
                type="button"
                onClick={() => setFriendsModalOpen(true)}
                className="text-xs font-semibold text-[#0072FF] hover:underline cursor-pointer"
              >
                Manage ({friendsList.length})
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Posts, reels &amp; completed trips shared with your friends appear seamlessly in your Home stream.
            </p>
          </div>

          {/* Destination Stories Quick List */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Stories
              </h2>
              <button
                type="button"
                onClick={() => nav('/reels')}
                className="text-xs font-semibold text-[#0072FF] hover:underline cursor-pointer"
              >
                Watch Reels
              </button>
            </div>
            <div className="space-y-2.5">
              {otherStoryGroups.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Stories from friends and travelers you follow will appear here.
                </p>
              ) : (
                otherStoryGroups.slice(0, 5).map((g) => (
                  <button
                    key={g.groupId}
                    type="button"
                    onClick={() => openStoryGroup(g.groupId)}
                    className="w-full flex items-center gap-3 text-left group cursor-pointer"
                  >
                    <div
                      className={`w-10 h-10 rounded-full shrink-0 ${
                        g.hasUnseen
                          ? 'p-[2px] bg-[conic-gradient(from_210deg,#833AB4_0deg,#C13584_75deg,#E1306C_135deg,#FD1D1D_195deg,#F77737_255deg,#FCAF45_315deg,#833AB4_360deg)]'
                          : 'p-[1.5px] bg-[#DBDBDB] dark:bg-slate-700'
                      }`}
                    >
                      <img
                        src={g.avatar}
                        alt={g.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full rounded-full object-cover border-2 border-white dark:border-slate-900"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate group-hover:text-[#0072FF]">
                        {g.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {g.slides[0]?.location || g.category}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#0072FF] shrink-0" />
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Quick TravelMate Tools */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-4 space-y-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Explore TravelMate
            </h2>
            <button
              type="button"
              onClick={() => nav('/globe')}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 hover:border-[#0072FF] border border-[#E6EAF2] dark:border-slate-700 flex items-center justify-between text-xs font-semibold cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#0072FF]" />
                <span>3D Journey Globe</span>
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>
            <button
              type="button"
              onClick={() => nav('/ai-planner')}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 hover:border-[#0072FF] border border-[#E6EAF2] dark:border-slate-700 flex items-center justify-between text-xs font-semibold cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#0072FF]" />
                <span>AI Trip Planner</span>
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>
            <button
              type="button"
              onClick={() => nav('/trips')}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 hover:border-[#0072FF] border border-[#E6EAF2] dark:border-slate-700 flex items-center justify-between text-xs font-semibold cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#0072FF]" />
                <span>Your Trips &amp; Highlights</span>
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>
          </div>
        </aside>
      </div>

      {/* Friends List Manager Modal */}
      {friendsModalOpen && (
        <div
          className="fixed inset-0 z-[1060] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setFriendsModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[88vh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-[#E6EAF2] dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="p-4 border-b border-[#E6EAF2] dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-[#0072FF]" />
                <div>
                  <h2 className="text-base font-bold">Friends List ({friendsList.length})</h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Share posts, reels &amp; completed trips with friends
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFriendsModalOpen(false)}
                aria-label="Close Friends List"
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={friendSearchQuery}
                  onChange={(e) => setFriendSearchQuery(e.target.value)}
                  placeholder="Find TravelMate users by name, @handle or email..."
                  className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs outline-none focus:border-[#0072FF]"
                />
              </div>

              {friendsList.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Your Friends
                  </div>
                  <div className="space-y-2">
                    {friendsList.map((f) => (
                      <div
                        key={f.uid}
                        className="p-2.5 rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/70 border border-[#E6EAF2] dark:border-slate-700 flex items-center gap-3"
                      >
                        <img
                          src={f.avatarUrl || DESTINATION_COVERS.defaultMountain}
                          alt={f.fullName}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-bold truncate">{f.fullName}</div>
                          <div className="text-[11px] text-slate-500 truncate">
                            @{f.username.replace(/^@/, '')}
                            {f.location ? ` · ${f.location}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            void removeFriendFromList(f.uid).then((next) => setFriendsList(next))
                          }}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Discover Travelers
                  </div>
                  {contactsPermissionGranted && (
                    <button
                      type="button"
                      onClick={() => {
                        void pickDeviceContactsWithPermission().then(({ supported, granted, contacts }) => {
                          setContactsPermissionGranted(granted)
                          if (!granted) return
                          if (!supported) {
                            showToast('Device contact picker is unavailable on this browser; use search above.')
                          } else if (contacts.length > 0 && contacts[0].name) {
                            setFriendSearchQuery(contacts[0].name)
                          }
                        })
                      }}
                      className="text-[11px] font-semibold text-[#0072FF] hover:underline cursor-pointer"
                    >
                      Phone Contacts
                    </button>
                  )}
                </div>
                {!contactsPermissionGranted ? (
                  <div className="p-3.5 rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/70 border border-[#E6EAF2] dark:border-slate-700 space-y-2.5">
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Contacts &amp; friends discovery is turned off. Grant permission to find TravelMate users or pick from your phone contacts.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void requestAppPermission(
                            'contacts',
                            'Allow TravelMate to access your contacts and friends directory to discover travelers and add friends.'
                          ).then((ok) => {
                            setContactsPermissionGranted(ok)
                            if (ok) {
                              setFriendSearching(true)
                              void searchTravelMateAccounts(friendSearchQuery, user?.uid)
                                .then((res) => setFriendCandidates(res))
                                .finally(() => setFriendSearching(false))
                            }
                          })
                        }}
                        className="px-3.5 py-2 rounded-xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
                      >
                        Allow Contacts Access
                      </button>
                    </div>
                  </div>
                ) : friendSearching ? (
                  <p className="text-xs text-slate-400 py-3">Searching TravelMate directory...</p>
                ) : friendCandidates.length === 0 ? (
                  <p className="text-xs text-slate-400 py-2">
                    {isFirebaseAccountEligibleForFirestore(firebaseUser)
                      ? 'No matching travelers found right now.'
                      : 'Sign in with a TravelMate account to search and sync live friends.'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {friendCandidates.map((cand) => {
                      const isAdded = friendUidSet.has(cand.uid)
                      return (
                        <div
                          key={cand.uid}
                          className="p-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 flex items-center gap-3"
                        >
                          <img
                            src={cand.avatarUrl || DESTINATION_COVERS.defaultMountain}
                            alt={cand.fullName}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-full object-cover shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-bold truncate">{cand.fullName}</div>
                            <div className="text-[11px] text-slate-500 truncate">
                              @{cand.username.replace(/^@/, '')}
                              {cand.location ? ` · ${cand.location}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isAdded}
                            onClick={() => {
                              void addFriendToList(cand).then((next) => {
                                setFriendsList(next)
                                showToast(`Added ${cand.fullName} to Friends`)
                              })
                            }}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                              isAdded
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600'
                                : 'bg-[#0072FF] text-white'
                            }`}
                          >
                            {isAdded ? (
                              <>
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>Friends</span>
                              </>
                            ) : (
                              <>
                                <UserPlus className="w-3.5 h-3.5" />
                                <span>Add</span>
                              </>
                            )}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Swipeable Photo/Video Lightbox Modal (Right-Hand Side Next Navigation Only) */}
      {lightboxItem && (() => {
        const slides =
          lightboxItem.slides.length > 0
            ? lightboxItem.slides
            : [{ type: 'image' as const, url: DESTINATION_COVERS.defaultMountain }]
        const slideIdx = Math.max(
          0,
          Math.min(carouselIdx[lightboxItem.id] || 0, slides.length - 1)
        )
        const current = slides[slideIdx]
        return (
          <div
            className="fixed inset-0 z-[1055] bg-black/92 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
            onClick={() => setLightboxItemId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full h-full sm:h-auto sm:max-w-2xl bg-slate-950 sm:rounded-3xl overflow-hidden border border-white/10 shadow-2xl flex flex-col justify-between"
            >
              <div className="px-4 py-3 flex items-center justify-between text-white border-b border-white/10">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setLightboxItemId(null)
                      openAuthorProfile(lightboxItem)
                    }}
                    className="text-xs font-bold truncate hover:text-[#38BDF8] cursor-pointer block text-left"
                  >
                    {lightboxItem.authorName}
                  </button>
                  <div className="text-[11px] text-white/70 truncate">
                    {lightboxItem.location}
                    {slides.length > 1 ? ` · ${slideIdx + 1}/${slides.length}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {current?.type === 'image' && (
                    <button
                      type="button"
                      onClick={() => {
                        void downloadFilteredImage(
                          current.url,
                          FILTER_CSS[lightboxItem.filter || 'original']?.css || 'none',
                          `travelmate-${lightboxItem.id}.jpg`
                        )
                        showToast('Downloading photo...')
                      }}
                      aria-label="Download photo"
                      className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLightboxItemId(null)}
                    aria-label="Close preview"
                    className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="relative bg-black flex-1 flex items-center justify-center max-h-[74vh] overflow-hidden">
                <div
                  ref={lightboxTrackRef}
                  onTouchStart={() => {
                    lightboxTouchingRef.current = true
                  }}
                  onTouchEnd={() => {
                    lightboxTouchingRef.current = false
                  }}
                  onTouchCancel={() => {
                    lightboxTouchingRef.current = false
                  }}
                  onScroll={() => {
                    const el = lightboxTrackRef.current
                    if (!el || el.clientWidth <= 0) return
                    const idx = Math.max(
                      0,
                      Math.min(slides.length - 1, Math.round(el.scrollLeft / el.clientWidth))
                    )
                    if (idx !== slideIdx) {
                      setCarouselIdx((prev) => ({ ...prev, [lightboxItem.id]: idx }))
                    }
                  }}
                  className="w-full h-full flex overflow-x-auto snap-x snap-mandatory no-scrollbar"
                  style={{
                    touchAction: 'pan-x pan-y',
                    WebkitOverflowScrolling: 'touch',
                    overscrollBehaviorX: 'contain',
                  }}
                >
                  {slides.map((slide, idx) => (
                    <div
                      key={`${idx}-${slide.url.slice(0, 20)}`}
                      className="w-full shrink-0 snap-center snap-always flex items-center justify-center"
                    >
                      {slide.type === 'video' ? (
                        <video
                          src={slide.url}
                          poster={slide.poster}
                          controls
                          playsInline
                          loop
                          muted
                          className="max-h-[70vh] w-auto object-contain"
                        />
                      ) : (
                        <img
                          src={slide.url}
                          alt={`${lightboxItem.location} slide ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          draggable={false}
                          style={{
                            filter: FILTER_CSS[lightboxItem.filter || 'original']?.css || 'none',
                          }}
                          className="max-h-[70vh] w-auto object-contain"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="px-4 py-3 flex items-center justify-between gap-4 text-white text-xs border-t border-white/10">
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => handleToggleLike(lightboxItem)}
                    className={`flex items-center gap-1.5 font-semibold cursor-pointer ${
                      lightboxItem.likedByMe ? 'text-rose-400' : 'text-white'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${lightboxItem.likedByMe ? 'fill-rose-400' : ''}`} />
                    <span className="tabular-nums">{lightboxItem.likesCount.toLocaleString()}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openCommentsSheetForItem(lightboxItem)}
                    className="flex items-center gap-1.5 font-semibold text-white hover:text-[#38BDF8] cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span className="tabular-nums">{lightboxItem.comments?.length || 0}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleBookmark(lightboxItem)}
                    className={`flex items-center gap-1.5 font-semibold cursor-pointer ${
                      lightboxItem.bookmarked ? 'text-[#38BDF8]' : 'text-white'
                    }`}
                  >
                    <Bookmark
                      className={`w-4 h-4 ${lightboxItem.bookmarked ? 'fill-[#38BDF8]' : ''}`}
                    />
                    <span>{lightboxItem.bookmarked ? 'Saved' : 'Save'}</span>
                  </button>
                </div>

                {slides.length > 1 && (
                  <CarouselDots
                    count={slides.length}
                    active={slideIdx}
                    onSelect={(idx) =>
                      setCarouselIdx((prev) => ({ ...prev, [lightboxItem.id]: idx }))
                    }
                  />
                )}

                <button
                  type="button"
                  onClick={() => void handleShareItem(lightboxItem)}
                  className="flex items-center gap-1.5 font-semibold cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{copiedId === lightboxItem.id ? 'Copied' : 'Share'}</span>
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Full Travel Blog Reader Modal */}
      {readingBlog && (() => {
        const matchedDestination = findTripRegistryMeta(readingBlog.location)
        const coverUrl = readingBlog.slides[0]?.url
        return (
          <div
            className="fixed inset-0 z-[1050] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setReadingBlogId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-2xl max-h-[90vh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl overflow-hidden flex flex-col border border-[#E6EAF2] dark:border-slate-800 shadow-2xl"
            >
              <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0072FF] truncate">
                    {readingBlog.blogCategory || 'Travel Blog'} · {readingBlog.readMinutes || 3} min read
                  </div>
                  <h2 className="text-base font-bold truncate">{readingBlog.title}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setReadingBlogId(null)}
                  aria-label="Close reader"
                  className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 overflow-y-auto space-y-5">
                {coverUrl && (
                  <img
                    src={coverUrl}
                    alt={readingBlog.title || 'Cover'}
                    className="w-full h-56 object-cover rounded-2xl"
                  />
                )}
                <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2 flex-wrap">
                  <span>
                    By{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setReadingBlogId(null)
                        openAuthorProfile(readingBlog)
                      }}
                      className="font-bold text-slate-900 dark:text-white hover:text-[#0072FF] cursor-pointer"
                    >
                      {readingBlog.authorName}
                    </button>{' '}
                    · {readingBlog.location}
                  </span>
                  {matchedDestination && (
                    <button
                      type="button"
                      onClick={() => {
                        setReadingBlogId(null)
                        navigateToTrip(matchedDestination.id, readingBlog)
                      }}
                      className="inline-flex items-center gap-1 text-[#0072FF] font-bold cursor-pointer hover:underline"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>Explore {matchedDestination.title}</span>
                    </button>
                  )}
                </div>
                {readingBlog.caption && (
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    {readingBlog.caption}
                  </p>
                )}
                {(readingBlog.blogSections || []).map((sec) => (
                  <section key={sec.id} className="space-y-2">
                    <h3 className="text-base font-bold">{sec.heading}</h3>
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {sec.body}
                    </p>
                    {sec.tip && (
                      <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                        <strong>Pro Tip:</strong> {sec.tip}
                      </div>
                    )}
                  </section>
                ))}
              </div>
              <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-4 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => handleToggleLike(readingBlog)}
                  className={`min-h-[36px] flex items-center gap-1.5 cursor-pointer ${
                    readingBlog.likedByMe ? 'text-rose-600' : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${readingBlog.likedByMe ? 'fill-rose-600' : ''}`} />
                  <span className="tabular-nums">{readingBlog.likesCount.toLocaleString()}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCommentsSheetForItem(readingBlog)}
                  className="min-h-[36px] flex items-center gap-1.5 text-slate-700 dark:text-slate-300 hover:text-[#0072FF] cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{readingBlog.comments?.length || 0} Comments</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareItem(readingBlog)}
                  className="min-h-[36px] flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{copiedId === readingBlog.id ? 'Copied' : 'Share'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleBookmark(readingBlog)}
                  className={`ml-auto min-h-[36px] flex items-center gap-1 cursor-pointer ${
                    readingBlog.bookmarked ? 'text-[#0072FF]' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Bookmark
                    className={`w-4 h-4 ${readingBlog.bookmarked ? 'fill-[#0072FF]' : ''}`}
                  />
                  <span>{readingBlog.bookmarked ? 'Saved' : 'Save'}</span>
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Instagram-style Interactive Comments Sheet */}
      {activeCommentsItem && (
        <PostCommentsSheet
          open={Boolean(activeCommentsItem)}
          onClose={() => setOpenCommentsId(null)}
          postLocation={activeCommentsItem.location}
          postAuthorHandle={activeCommentsItem.authorHandle}
          postAuthorUid={activeCommentsItem.authorId}
          postAuthorAvatar={activeCommentsItem.authorAvatar}
          postCaption={activeCommentsItem.caption}
          postCreatedAt={activeCommentsItem.createdAt}
          comments={activeCommentsItem.comments || []}
          allowComments={activeCommentsItem.allowComments}
          isPostOwner={isCurrentUserItemOwner(activeCommentsItem)}
          viewerUid={user?.uid || user?.id}
          viewerName={viewerName}
          viewerHandle={viewerHandle}
          viewerAvatar={viewerAvatar}
          loading={commentsLoadingId === activeCommentsItem.id}
          onAddComment={(text, replyToHandle) =>
            handleAddComment(activeCommentsItem, text, replyToHandle)
          }
          onLikeComment={(commentId, currentLikes) =>
            handleToggleCommentLike(activeCommentsItem, commentId, currentLikes)
          }
          onDeleteComment={(commentId) =>
            handleDeleteComment(activeCommentsItem, commentId)
          }
          onReportComment={(comment) => {
            if (!comment.authorUid) return
            setReportTarget({
              targetType: 'comment',
              targetId: comment.id,
              targetUid: comment.authorUid,
              parentContextId: activeCommentsItem.id,
              displayLabel: `Comment by ${comment.authorHandle || comment.authorName}`,
            })
          }}
          onToggleAllowComments={() => handleToggleAllowComments(activeCommentsItem)}
        />
      )}

      <ReportModal
        open={Boolean(reportTarget)}
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onSubmitted={(res) => {
          showToast(res.duplicate ? 'Report already submitted' : 'Report submitted confidentially')
        }}
      />
    </div>
  )
}
