import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  BadgeCheck,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Compass,
  Film,
  Flag,
  Grid3x3,
  Heart,
  Layers,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Play,
  Route,
  Share2,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react'
import { CommentCardsPanel } from '../components/PostCommentsSheet'
import { ReportModal, type ReportTargetDescriptor } from '../components/ReportModal'
import { useVideoCall } from '../contexts/VideoCallContext'
import { useAuth } from '../hooks/useAuth'
import {
  FILTER_CSS,
  addPostComment,
  deletePostComment,
  fetchSharedStoriesFromFirestore,
  formatInstagramShortTime,
  loadFeedPosts,
  loadReels,
  loadStoryGroups,
  togglePostCommentLike,
  togglePostLike,
  type CreatedPost,
  type CreatedReel,
  type FeedComment,
  type FilterPreset,
  type TravelStoryGroup,
} from '../lib/createStore'
import { DESTINATION_COVERS } from '../lib/destinationCovers'
import {
  fetchFollowLists,
  fetchOtherUserFollowLists,
  followUser,
  getOtherUserConnections,
  isFollowingEntry,
  isSeedTravelerUid,
  loadLocalFollowState,
  resolveOtherUserProfile,
  subscribeToOtherUserFollowLists,
  unfollowUser,
  type FollowUserEntry,
} from '../lib/followList'
import { loadUserProfile } from '../lib/profile'
import { DEFAULT_COVER_PHOTO, DEFAULT_PROFILE_AVATAR } from '../lib/profileMedia'
import { makeDirectChatId, type ChatPeer } from '../lib/messaging'
import {
  addFriendToList,
  addRemoteSharedItemComment,
  deleteRemoteSharedComment,
  fetchFriendsList,
  fetchSharedFeedComments,
  fetchSharedFeedFromFirestore,
  getSharedItemLocalInteraction,
  loadLocalFriendsList,
  loadSharedCompletedTrips,
  normalizeAudience,
  removeFriendFromList,
  toggleRemoteSharedCommentLike,
  toggleRemoteSharedItemLike,
  toggleSharedCompletedTripLike,
  type FirestoreSharedFeedDoc,
  type SharedCompletedTripPost,
  type TravelMateFriend,
} from '../lib/sharedFeed'

type ProfileTab = 'posts' | 'reels' | 'trips'

interface AuthorPostItem {
  id: string
  source: 'local-post' | 'remote-shared'
  postKind: 'photo' | 'blog'
  title?: string
  location: string
  caption: string
  slides: Array<{ type: 'image' | 'video'; url: string; poster?: string }>
  filter?: FilterPreset
  likesCount: number
  likedByMe: boolean
  allowComments: boolean
  comments: FeedComment[]
  createdAt: string
}

const HANDLE_CANON_MAP: Record<string, string> = {
  seed_friend_priya: 'priya_wanders',
  priya_wanders: 'priya_wanders',
  seed_friend_aarav: 'aarav_trails',
  'aarav-mehta': 'aarav_trails',
  aarav_trails: 'aarav_trails',
  seed_friend_rohan: 'sunsets_south',
  sunsets_south: 'sunsets_south',
  seed_clara_noah: 'alpine_frames',
  alpine_frames: 'alpine_frames',
  'ananya-sharma': 'ananya_writes',
  ananya_writes: 'ananya_writes',
  theexplorer: 'theexplorer',
  'kenji-sato': 'tokyo_after_dark',
  seed_kenji_sato: 'tokyo_after_dark',
  tokyo_after_dark: 'tokyo_after_dark',
  'marco-rossi': 'coastal_frames',
  coastal_frames: 'coastal_frames',
  alpine_diaries: 'alpine_diaries',
  desert_horizon: 'desert_horizon',
}

function canonicalKey(uidOrHandle?: string): string {
  const clean = String(uidOrHandle || '')
    .replace(/^@/, '')
    .trim()
    .toLowerCase()
  return HANDLE_CANON_MAP[clean] || clean
}

function matchesTargetAuthor(
  target: FollowUserEntry,
  authorId?: string,
  authorHandle?: string
): boolean {
  if (authorId && authorId === target.uid) return true
  const targetHandleCanon = canonicalKey(target.username)
  const targetUidCanon = canonicalKey(target.uid)
  const itemHandleCanon = canonicalKey(authorHandle)
  const itemUidCanon = canonicalKey(authorId)
  return Boolean(
    (itemHandleCanon &&
      (itemHandleCanon === targetHandleCanon || itemHandleCanon === targetUidCanon)) ||
      (itemUidCanon && (itemUidCanon === targetUidCanon || itemUidCanon === targetHandleCanon))
  )
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'TM'
  return parts
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

export default function UserProfilePage() {
  const nav = useNavigate()
  const loc = useLocation()
  const { userId } = useParams<{ userId: string }>()
  const { user } = useAuth()
  const { startCall } = useVideoCall()

  const locationHint = (loc.state as { author?: Partial<FollowUserEntry> } | null)?.author
  const viewerUid = user?.uid || user?.id

  const [viewerProfile, setViewerProfile] = useState<{
    uid: string
    fullName: string
    username: string
    avatarUrl?: string
    location?: string
  }>({
    uid: viewerUid || 'guest',
    fullName: user?.user_metadata?.full_name || user?.displayName || 'Traveler',
    username: user?.email ? user.email.split('@')[0] : 'traveler',
    avatarUrl: user?.user_metadata?.avatar_url || user?.photoURL || undefined,
    location: '',
  })

  const [targetUser, setTargetUser] = useState<FollowUserEntry>(() => ({
    uid: decodeURIComponent(userId || 'traveler'),
    fullName: locationHint?.fullName || 'Traveler',
    username: locationHint?.username || decodeURIComponent(userId || 'traveler'),
    avatarUrl: '',
    coverUrl: '',
    location: locationHint?.location || '',
    bio: '',
    isVerified: false,
    isPublicFigure: false,
  }))

  const [activeTab, setActiveTab] = useState<ProfileTab>('posts')
  const [followingList, setFollowingList] = useState<FollowUserEntry[]>(
    () => loadLocalFollowState(viewerUid).following
  )
  const [friendsList, setFriendsList] = useState<TravelMateFriend[]>(() =>
    loadLocalFriendsList(viewerUid)
  )
  const [posts, setPosts] = useState<CreatedPost[]>(() => loadFeedPosts())
  const [reels] = useState<CreatedReel[]>(() => loadReels())
  const [sharedTrips, setSharedTrips] = useState<SharedCompletedTripPost[]>(
    () => loadSharedCompletedTrips()
  )
  const [remoteDocs, setRemoteDocs] = useState<FirestoreSharedFeedDoc[]>([])
  const [storyGroups, setStoryGroups] = useState<TravelStoryGroup[]>([])
  const [localTick, setLocalTick] = useState(0)
  const [busyFollow, setBusyFollow] = useState(false)
  const [busyFriend, setBusyFriend] = useState(false)
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null)
  const [selectedSlideIdx, setSelectedSlideIdx] = useState(0)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [reportTarget, setReportTarget] = useState<ReportTargetDescriptor | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [remoteConnections, setRemoteConnections] = useState<{
    followers: FollowUserEntry[]
    following: FollowUserEntry[]
  } | null>(null)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2400)
  }

  useEffect(() => {
    let active = true
    loadUserProfile(
      user
        ? { id: user.id, email: user.email, user_metadata: user.user_metadata }
        : undefined
    ).then(({ profile }) => {
      if (!active) return
      const vProfile = {
        uid: viewerUid || profile.id || 'guest',
        fullName: profile.full_name || 'Traveler',
        username: profile.username || 'traveler',
        avatarUrl: profile.avatar_url || undefined,
        location: profile.location || '',
      }
      setViewerProfile(vProfile)
      setStoryGroups(
        loadStoryGroups({
          uid: vProfile.uid,
          name: vProfile.fullName,
          handle: `@${vProfile.username.replace(/^@/, '')}`,
          avatar: vProfile.avatarUrl,
        })
      )
    })
    return () => {
      active = false
    }
  }, [user, viewerUid])

  useEffect(() => {
    if (!userId) return
    let active = true
    void resolveOtherUserProfile(userId, locationHint).then((resolved) => {
      if (!active) return
      setTargetUser(resolved)
    })
    return () => {
      active = false
    }
  }, [userId, locationHint])

  // Redirect cleanly to own /profile if user opens themselves
  useEffect(() => {
    const cleanViewerHandle = viewerProfile.username.replace(/^@/, '').toLowerCase()
    const cleanTargetHandle = targetUser.username.replace(/^@/, '').toLowerCase()
    const isSelf =
      (viewerUid && targetUser.uid === viewerUid) ||
      (cleanTargetHandle && cleanTargetHandle === cleanViewerHandle && targetUser.uid === viewerProfile.uid)
    if (isSelf) {
      nav('/profile', { replace: true })
    }
  }, [viewerUid, viewerProfile, targetUser, nav])

  useEffect(() => {
    let active = true
    void fetchFollowLists(viewerUid).then(({ following }) => {
      if (active) setFollowingList(following)
    })
    void fetchFriendsList(viewerUid).then((friends) => {
      if (active) setFriendsList(friends)
    })
    void fetchSharedFeedFromFirestore(viewerUid).then((docs) => {
      if (active) setRemoteDocs(docs)
    })
    void fetchSharedStoriesFromFirestore(viewerUid).then((remoteStories) => {
      if (!active) return
      setStoryGroups(
        loadStoryGroups(
          {
            uid: viewerUid,
            name: viewerProfile.fullName,
            handle: `@${viewerProfile.username.replace(/^@/, '')}`,
            avatar: viewerProfile.avatarUrl,
          },
          remoteStories
        )
      )
    })

    const onFollowUpdate = () => {
      setFollowingList(loadLocalFollowState(viewerUid).following)
    }
    const onFeedUpdate = () => {
      setPosts(loadFeedPosts())
      setSharedTrips(loadSharedCompletedTrips())
      setLocalTick((t) => t + 1)
    }

    window.addEventListener('travelmate_follow_updated', onFollowUpdate)
    window.addEventListener('travelmate_feed_updated', onFeedUpdate)
    return () => {
      active = false
      window.removeEventListener('travelmate_follow_updated', onFollowUpdate)
      window.removeEventListener('travelmate_feed_updated', onFeedUpdate)
    }
  }, [viewerUid])

  const isFollowing = useMemo(
    () =>
      isFollowingEntry(followingList, {
        uid: targetUser.uid,
        username: targetUser.username,
      }),
    [followingList, targetUser]
  )

  const isFriend = useMemo(
    () =>
      friendsList.some((f) =>
        matchesTargetAuthor(targetUser, f.uid, f.username)
      ),
    [friendsList, targetUser]
  )

  useEffect(() => {
    setRemoteConnections(null)
    if (!targetUser.uid || isSeedTravelerUid(targetUser.uid) || targetUser.isPublicFigure) {
      return
    }
    let active = true
    void fetchOtherUserFollowLists(targetUser.uid).then((conns) => {
      if (active && conns) setRemoteConnections(conns)
    })
    const unsubscribe = subscribeToOtherUserFollowLists(targetUser.uid, viewerUid, (conns) => {
      if (active) setRemoteConnections(conns)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [targetUser.uid, targetUser.isPublicFigure, viewerUid])

  const connections = useMemo(
    () =>
      getOtherUserConnections(
        targetUser,
        {
          uid: viewerProfile.uid,
          fullName: viewerProfile.fullName,
          username: viewerProfile.username,
          avatarUrl: viewerProfile.avatarUrl,
          location: viewerProfile.location,
        },
        isFollowing,
        remoteConnections
      ),
    [targetUser, viewerProfile, isFollowing, remoteConnections]
  )

  const canSeeAudience = useCallback(
    (aud?: string) => {
      const norm = normalizeAudience(aud)
      if (norm === 'Private') return false
      if (norm === 'Public') return true
      return isFriend || isFollowing
    },
    [isFriend, isFollowing]
  )

  const authorPosts = useMemo<AuthorPostItem[]>(() => {
    const map = new Map<string, AuthorPostItem>()

    for (const p of posts) {
      if (!matchesTargetAuthor(targetUser, p.authorId, p.authorHandle)) continue
      if (!canSeeAudience(p.audience)) continue
      const slides =
        p.mediaSlides && p.mediaSlides.length > 0
          ? p.mediaSlides
          : (p.photos && p.photos.length > 0 ? p.photos : [DESTINATION_COVERS.defaultMountain]).map(
              (url) => ({ type: 'image' as const, url })
            )
      map.set(p.id, {
        id: p.id,
        source: 'local-post',
        postKind: p.kind,
        title: p.blogTitle,
        location: p.location,
        caption: p.caption,
        slides,
        filter: p.filter || 'original',
        likesCount: p.likesCount,
        likedByMe: Boolean(p.likedByMe),
        allowComments: p.allowComments !== false,
        comments: p.comments || [],
        createdAt: p.createdAt,
      })
    }

    for (const docItem of remoteDocs) {
      if (docItem.itemType !== 'post') continue
      if (!matchesTargetAuthor(targetUser, docItem.authorUid, docItem.authorUsername)) continue
      if (!canSeeAudience(docItem.audience)) continue
      const inter = getSharedItemLocalInteraction(docItem.id)
      const slides = (docItem.mediaUrls.length > 0
        ? docItem.mediaUrls
        : [DESTINATION_COVERS.defaultMountain]
      ).map((url, idx) => ({
        type: (docItem.mediaTypes?.[idx] === 'video' ? 'video' : 'image') as 'image' | 'video',
        url,
      }))
      map.set(docItem.id, {
        id: docItem.id,
        source: 'remote-shared',
        postKind: docItem.postKind === 'blog' ? 'blog' : 'photo',
        title: docItem.title,
        location: docItem.location,
        caption: docItem.caption,
        slides,
        likesCount: Math.max(0, docItem.likesCount + (inter.likedByMe ? 1 : 0)),
        likedByMe: inter.likedByMe,
        allowComments:
          inter.allowCommentsOverride !== undefined
            ? inter.allowCommentsOverride
            : docItem.allowComments !== false,
        comments: inter.extraComments,
        createdAt: docItem.createdAt,
      })
    }

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posts, remoteDocs, targetUser, canSeeAudience, localTick])

  const authorReels = useMemo(() => {
    return reels.filter(
      (r) =>
        matchesTargetAuthor(targetUser, r.authorId, r.authorHandle) &&
        canSeeAudience(r.audience)
    )
  }, [reels, targetUser, canSeeAudience])

  const authorTrips = useMemo(() => {
    const map = new Map<string, SharedCompletedTripPost>()
    for (const trip of sharedTrips) {
      if (!matchesTargetAuthor(targetUser, trip.authorId, trip.authorHandle)) continue
      if (!canSeeAudience(trip.audience)) continue
      map.set(trip.id, trip)
    }
    for (const docItem of remoteDocs) {
      if (docItem.itemType !== 'completed_trip') continue
      if (!matchesTargetAuthor(targetUser, docItem.authorUid, docItem.authorUsername)) continue
      if (!canSeeAudience(docItem.audience)) continue
      const inter = getSharedItemLocalInteraction(docItem.id)
      const photos =
        docItem.mediaUrls.length > 0 ? docItem.mediaUrls : [DESTINATION_COVERS.defaultMountain]
      map.set(docItem.id, {
        id: docItem.id,
        tripId: docItem.tripId || docItem.id,
        authorId: docItem.authorUid,
        authorName: docItem.authorName,
        authorHandle: `@${docItem.authorUsername.replace(/^@/, '')}`,
        authorAvatar: docItem.authorAvatarUrl,
        title: docItem.title || docItem.location,
        destination: docItem.location,
        country: docItem.location.split(',').pop()?.trim() || '',
        routeSummary: docItem.tripRoute || docItem.location,
        flag: docItem.tripFlag || '🌍',
        daysCount: docItem.tripDays || 3,
        distanceKm: docItem.tripDistanceKm || 0,
        budgetInr: docItem.tripBudgetInr || 0,
        caption: docItem.caption,
        photos,
        hashtags: docItem.hashtags || [],
        music: docItem.music,
        audience: normalizeAudience(docItem.audience) === 'Friends' ? 'Friends' : 'Public',
        allowComments: docItem.allowComments !== false,
        likesCount: Math.max(0, docItem.likesCount + (inter.likedByMe ? 1 : 0)),
        likedByMe: inter.likedByMe,
        comments: inter.extraComments,
        createdAt: docItem.createdAt,
      })
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedTrips, remoteDocs, targetUser, canSeeAudience, localTick])

  const matchingStory = useMemo(() => {
    const targetClean = canonicalKey(targetUser.username)
    return storyGroups.find((g) => canonicalKey(g.authorHandle) === targetClean) || null
  }, [storyGroups, targetUser.username])

  const selectedPost = useMemo(
    () => (selectedPostId ? authorPosts.find((p) => p.id === selectedPostId) || null : null),
    [authorPosts, selectedPostId]
  )

  useEffect(() => {
    if (!selectedPost || selectedPost.source !== 'remote-shared') return
    void fetchSharedFeedComments(selectedPost.id).then(() => setLocalTick((t) => t + 1))
  }, [selectedPost?.id, selectedPost?.source])

  const totalPostsCount = authorPosts.length + authorReels.length + authorTrips.length

  const handleToggleFollow = async () => {
    setBusyFollow(true)
    try {
      if (isFollowing) {
        const next = await unfollowUser(targetUser.uid, viewerProfile.uid)
        setFollowingList(next)
        showToast(`Unfollowed ${targetUser.fullName}`)
      } else {
        const next = await followUser(targetUser, viewerProfile)
        setFollowingList(next)
        showToast(`Following ${targetUser.fullName}`)
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not update follow status.')
    } finally {
      setBusyFollow(false)
    }
  }

  const handleToggleFriend = async () => {
    setBusyFriend(true)
    try {
      if (isFriend) {
        const existing = friendsList.find((f) =>
          matchesTargetAuthor(targetUser, f.uid, f.username)
        )
        const next = await removeFriendFromList(existing?.uid || targetUser.uid)
        setFriendsList(next)
        showToast(`Removed ${targetUser.fullName} from Friends`)
      } else {
        const next = await addFriendToList({
          uid: targetUser.uid,
          fullName: targetUser.fullName,
          username: targetUser.username,
          avatarUrl: targetUser.avatarUrl,
          location: targetUser.location,
        })
        setFriendsList(next)
        showToast(`Added ${targetUser.fullName} as a Friend`)
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not update friend status.')
    } finally {
      setBusyFriend(false)
    }
  }

  const handleShareProfile = async () => {
    const cleanHandle = targetUser.username.replace(/^@/, '')
    const text = `Check out ${targetUser.fullName} (@${cleanHandle}) on TravelMate!`
    try {
      if (navigator.share) {
        await navigator.share({ title: `${targetUser.fullName} · TravelMate`, text })
        return
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        showToast('Profile link copied')
      }
    } catch {}
  }

  const openConnections = (tab: 'followers' | 'following') => {
    nav(`/user/${encodeURIComponent(targetUser.uid)}/connections/${tab}`, {
      state: { author: targetUser },
    })
  }

  const visitCompletedTrip = (trip: SharedCompletedTripPost) => {
    nav(`/trip/${encodeURIComponent(trip.tripId)}`, {
      state: {
        fromHome: true,
        fromPath: `/user/${encodeURIComponent(targetUser.uid)}`,
        isVisitorView: true,
        visitorAuthor: {
          uid: targetUser.uid,
          name: targetUser.fullName,
          handle: `@${targetUser.username.replace(/^@/, '')}`,
          avatar: targetUser.avatarUrl,
          sharedAt: trip.createdAt,
        },
        visitedTrip: {
          id: trip.tripId,
          title: trip.title,
          destination: trip.destination,
          routeSummary: trip.routeSummary,
          daysCount: trip.daysCount,
          totalDistanceKm: trip.distanceKm,
          totalBudgetInr: trip.budgetInr,
          flag: trip.flag,
          coverImage: trip.photos[0],
          photos: trip.photos,
          description: trip.caption,
          tags: trip.hashtags,
        },
      },
    })
  }

  const handleBack = () => {
    if (window.history.length > 1) {
      nav(-1)
      return
    }
    nav('/home')
  }

  const cleanHandle = targetUser.username.replace(/^@/, '')

  return (
    <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 text-slate-900 dark:text-white pb-10">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-3xl mx-auto px-4 h-[56px] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Back"
            className="w-10 h-10 -ml-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="flex-1 min-w-0 flex items-center justify-center gap-1">
            <h1 className="text-sm sm:text-base font-bold truncate">@{cleanHandle}</h1>
            {targetUser.isVerified && (
              <BadgeCheck className="w-4 h-4 text-[#0095F6] fill-[#0095F6] stroke-white shrink-0" />
            )}
          </div>

          <div className="flex items-center gap-1 -mr-2 shrink-0 relative">
            <button
              type="button"
              onClick={() => void handleShareProfile()}
              aria-label="Share profile"
              className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
            >
              <Share2 className="w-4 h-4" />
            </button>
            {targetUser.uid !== viewerUid && !isSeedTravelerUid(targetUser.uid) && (
              <>
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  aria-label="Profile options"
                  className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                >
                  <MoreHorizontal className="w-5 h-5" />
                </button>
                {profileMenuOpen && (
                  <div className="absolute right-0 top-11 w-48 rounded-2xl bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 shadow-xl py-1.5 z-40">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false)
                        setReportTarget({
                          targetType: 'user',
                          targetId: targetUser.uid,
                          targetUid: targetUser.uid,
                          displayLabel: targetUser.username ? `@${targetUser.username}` : targetUser.fullName,
                        })
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2 cursor-pointer"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>Report user</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-4 space-y-5">
        {/* Profile Hero Card */}
        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-xs">
          {/* Cover Banner */}
          <div className="h-32 sm:h-40 w-full relative overflow-hidden bg-slate-200 dark:bg-slate-800">
            <img
              src={targetUser.coverUrl || DEFAULT_COVER_PHOTO}
              alt={`${targetUser.fullName} cover`}
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.src = DEFAULT_COVER_PHOTO
              }}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
          </div>

          <div className="px-4 sm:px-6 pb-5">
            {/* Overlapping Avatar + Stats Row */}
            <div className="flex items-start gap-4 sm:gap-6 -mt-10 sm:-mt-12 relative z-10">
              <button
                type="button"
                onClick={() => {
                  if (matchingStory) {
                    nav(`/stories/${encodeURIComponent(matchingStory.groupId)}`, {
                      state: { from: `/user/${encodeURIComponent(targetUser.uid)}` },
                    })
                  }
                }}
                disabled={!matchingStory}
                title={matchingStory ? `Watch ${targetUser.fullName}'s story` : targetUser.fullName}
                className={`shrink-0 rounded-full ${matchingStory ? 'cursor-pointer' : 'cursor-default'}`}
              >
                <div
                  className={`w-22 h-22 sm:w-26 sm:h-26 rounded-full ${
                    matchingStory
                      ? matchingStory.hasUnseen
                        ? 'p-[3px] bg-[conic-gradient(from_210deg,#833AB4_0deg,#C13584_75deg,#E1306C_135deg,#FD1D1D_195deg,#F77737_255deg,#FCAF45_315deg,#833AB4_360deg)]'
                        : 'p-[2.5px] bg-[#DBDBDB] dark:bg-slate-700'
                      : 'p-[3px] bg-white dark:bg-slate-900'
                  } shadow-md`}
                >
                  <div className="w-full h-full rounded-full overflow-hidden bg-white dark:bg-slate-900 p-[2px]">
                    <img
                      src={targetUser.avatarUrl || DEFAULT_PROFILE_AVATAR}
                      alt={targetUser.fullName}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.src = DEFAULT_PROFILE_AVATAR
                      }}
                      className="w-full h-full rounded-full object-cover bg-slate-100 dark:bg-slate-800"
                    />
                  </div>
                </div>
              </button>

              {/* Posts / Followers / Following Counters */}
              <div className="flex-1 grid grid-cols-3 gap-2 pt-12 sm:pt-14 text-center">
                <div className="py-1">
                  <div className="text-lg sm:text-2xl font-extrabold tabular-nums leading-tight">
                    {totalPostsCount}
                  </div>
                  <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
                    Posts
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openConnections('followers')}
                  className="py-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <div className="text-lg sm:text-2xl font-extrabold tabular-nums leading-tight">
                    {targetUser.followersLabel && targetUser.followersLabel !== 'Verified'
                      ? targetUser.followersLabel
                      : connections.followers.length}
                  </div>
                  <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
                    Followers
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => openConnections('following')}
                  className="py-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <div className="text-lg sm:text-2xl font-extrabold tabular-nums leading-tight">
                    {connections.following.length}
                  </div>
                  <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
                    Following
                  </div>
                </button>
              </div>
            </div>

            {/* Name, Category, Location, Bio */}
            <div className="mt-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                  {targetUser.fullName}
                </h2>
                {targetUser.isVerified && (
                  <BadgeCheck className="w-5 h-5 text-[#0095F6] fill-[#0095F6] stroke-white shrink-0" />
                )}
              </div>

              {(targetUser.category || targetUser.location) && (
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-slate-400">
                  {targetUser.category && (
                    <span className="font-semibold text-[#0072FF] dark:text-[#38BDF8]">
                      {targetUser.category}
                    </span>
                  )}
                  {targetUser.category && targetUser.location && <span aria-hidden="true">·</span>}
                  {targetUser.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#0072FF] shrink-0" />
                      <span>{targetUser.location}</span>
                    </span>
                  )}
                </div>
              )}

              {targetUser.bio && (
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed pt-0.5">
                  {targetUser.bio}
                </p>
              )}
            </div>

            {/* Action Buttons: Follow + Friends */}
            <div className="flex items-center gap-2.5 mt-4">
              <button
                type="button"
                disabled={busyFollow}
                onClick={() => void handleToggleFollow()}
                className={`flex-1 h-[42px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 ${
                  isFollowing
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                    : 'bg-gradient-to-r from-[#0072FF] to-[#0099FF] text-white shadow-sm shadow-[#0072FF]/20 hover:opacity-95'
                }`}
              >
                {isFollowing ? (
                  <>
                    <UserCheck className="w-4 h-4 text-[#0072FF]" />
                    <span>Following</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>Follow</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={busyFriend}
                onClick={() => void handleToggleFriend()}
                className={`h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 border transition-all cursor-pointer disabled:opacity-50 ${
                  isFriend
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    : 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>{isFriend ? 'Friends' : 'Add Friend'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const peer: ChatPeer = {
                    uid: targetUser.uid,
                    fullName: targetUser.fullName,
                    username: targetUser.username,
                    avatarUrl: targetUser.avatarUrl,
                    location: targetUser.location,
                    relationship: isFriend ? 'friend' : isFollowing ? 'following' : 'traveler',
                    isSeedAccount: isSeedTravelerUid(targetUser.uid),
                  }
                  const chatId = makeDirectChatId(viewerProfile.uid, targetUser.uid)
                  nav(`/messages/${encodeURIComponent(chatId)}`, { state: { peer } })
                }}
                aria-label={`Message ${targetUser.fullName}`}
                className="h-[42px] px-3.5 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:border-[#0072FF] text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" />
                <span className="hidden sm:inline">Message</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const peer: ChatPeer = {
                    uid: targetUser.uid,
                    fullName: targetUser.fullName,
                    username: targetUser.username,
                    avatarUrl: targetUser.avatarUrl,
                    location: targetUser.location,
                    relationship: isFriend ? 'friend' : isFollowing ? 'following' : 'traveler',
                    isSeedAccount: isSeedTravelerUid(targetUser.uid),
                  }
                  void startCall(peer, 'video')
                }}
                aria-label={`Video call ${targetUser.fullName}`}
                className="w-[42px] h-[42px] rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:border-[#0072FF] text-[#0072FF] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <Video className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* Tabs: Posts | Reels | Completed Trips */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-1 grid grid-cols-3 gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('posts')}
            className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'posts'
                ? 'bg-[#0072FF] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Grid3x3 className="w-4 h-4" />
            <span>Posts ({authorPosts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('reels')}
            className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'reels'
                ? 'bg-[#0072FF] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Film className="w-4 h-4" />
            <span>Reels ({authorReels.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('trips')}
            className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'trips'
                ? 'bg-[#0072FF] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Compass className="w-4 h-4" />
            <span>Trips ({authorTrips.length})</span>
          </button>
        </div>

        {/* Tab Body */}
        {activeTab === 'posts' && (
          <>
            {authorPosts.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 py-14 px-6 text-center space-y-2">
                <Grid3x3 className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                <p className="text-sm font-bold">No public posts yet</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  When {targetUser.fullName.split(' ')[0]} shares photos or travel blogs, they will appear here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5">
                {authorPosts.map((post) => {
                  const thumb = post.slides[0]?.url || DESTINATION_COVERS.defaultMountain
                  return (
                    <button
                      key={post.id}
                      type="button"
                      onClick={() => {
                        setSelectedSlideIdx(0)
                        setSelectedPostId(post.id)
                      }}
                      className="relative aspect-square rounded-xl sm:rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 group cursor-pointer"
                    >
                      <img
                        src={thumb}
                        alt={post.title || post.location}
                        referrerPolicy="no-referrer"
                        style={{ filter: FILTER_CSS[post.filter || 'original']?.css || 'none' }}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-end p-2">
                        <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-2 text-white text-[11px] font-bold">
                          <span className="inline-flex items-center gap-1">
                            <Heart className="w-3.5 h-3.5 fill-white" />
                            {post.likesCount}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MessageCircle className="w-3.5 h-3.5 fill-white" />
                            {post.comments.length}
                          </span>
                        </div>
                      </div>
                      {post.slides.length > 1 && (
                        <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/50 text-white flex items-center justify-center">
                          <Layers className="w-3.5 h-3.5" />
                        </div>
                      )}
                      {post.postKind === 'blog' && (
                        <div className="absolute top-2 left-2 w-6 h-6 rounded-full bg-black/50 text-white flex items-center justify-center">
                          <BookOpen className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </>
        )}

        {activeTab === 'reels' && (
          <>
            {authorReels.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 py-14 px-6 text-center space-y-2">
                <Film className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                <p className="text-sm font-bold">No travel reels yet</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Short vertical clips from {targetUser.fullName.split(' ')[0]} will show here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5">
                {authorReels.map((reel) => (
                  <button
                    key={reel.id}
                    type="button"
                    onClick={() => nav(`/reels/${encodeURIComponent(reel.id)}`)}
                    className="relative aspect-[9/16] rounded-xl sm:rounded-2xl overflow-hidden bg-slate-900 group cursor-pointer"
                  >
                    <img
                      src={reel.frames[0] || reel.videoDataUrl || DESTINATION_COVERS.defaultMountain}
                      alt={reel.title}
                      referrerPolicy="no-referrer"
                      style={{ filter: FILTER_CSS[reel.filter || 'original']?.css || 'none' }}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent" />
                    <div className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/45 text-white flex items-center justify-center">
                      <Play className="w-3.5 h-3.5 fill-white ml-0.5" />
                    </div>
                    <div className="absolute bottom-2 inset-x-2 text-left text-white">
                      <div className="text-[11px] font-bold truncate">{reel.title}</div>
                      <div className="text-[10px] text-white/80 truncate">{reel.location}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {activeTab === 'trips' && (
          <>
            {authorTrips.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 py-14 px-6 text-center space-y-2">
                <Compass className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                <p className="text-sm font-bold">No completed trips shared yet</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Shared trip itineraries by {targetUser.fullName.split(' ')[0]} will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {authorTrips.map((trip) => (
                  <div
                    key={trip.id}
                    className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-2xs flex flex-col sm:flex-row"
                  >
                    <button
                      type="button"
                      onClick={() => visitCompletedTrip(trip)}
                      className="sm:w-48 h-44 sm:h-auto shrink-0 overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer"
                    >
                      <img
                        src={trip.photos[0] || DESTINATION_COVERS.defaultMountain}
                        alt={trip.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover hover:scale-105 transition-transform duration-300"
                      />
                    </button>

                    <div className="flex-1 p-4 flex flex-col justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <span>{trip.flag}</span>
                          <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                            {trip.destination}
                          </span>
                          <span>·</span>
                          <span className="tabular-nums">{trip.daysCount} days</span>
                        </div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                          {trip.title}
                        </h3>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <Route className="w-3.5 h-3.5 text-[#0072FF] shrink-0" />
                          <span className="truncate">{trip.routeSummary}</span>
                        </div>
                        {trip.caption && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 pt-1">
                            {trip.caption}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                          <button
                            type="button"
                            onClick={() => {
                              if (trip.id.startsWith('shared-trip-') || sharedTrips.some((t) => t.id === trip.id)) {
                                setSharedTrips(toggleSharedCompletedTripLike(trip.id))
                              } else {
                                void toggleRemoteSharedItemLike(trip.id, trip.likesCount).then(() =>
                                  setLocalTick((t) => t + 1)
                                )
                              }
                            }}
                            className={`inline-flex items-center gap-1 font-semibold cursor-pointer ${
                              trip.likedByMe ? 'text-rose-500' : 'hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            <Heart className={`w-4 h-4 ${trip.likedByMe ? 'fill-rose-500' : ''}`} />
                            <span className="tabular-nums">{trip.likesCount}</span>
                          </button>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <MessageCircle className="w-4 h-4" />
                            <span>{trip.comments.length}</span>
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => visitCompletedTrip(trip)}
                          className="min-h-[38px] px-4 rounded-xl bg-[#0072FF] hover:bg-blue-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Compass className="w-3.5 h-3.5" />
                          <span>Visit Trip</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {/* Post Detail + Comments Modal */}
      {selectedPost && (
        <div
          className="fixed inset-0 z-[1100] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedPostId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[92vh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={targetUser.avatarUrl || DESTINATION_COVERS.defaultMountain}
                  alt={targetUser.fullName}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">{targetUser.fullName}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {selectedPost.location} · {formatInstagramShortTime(selectedPost.createdAt)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPostId(null)}
                aria-label="Close post"
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto">
              {/* Slide Viewer */}
              <div className="relative bg-black aspect-[4/5] max-h-[50vh] w-full flex items-center justify-center overflow-hidden">
                {(() => {
                  const slides = selectedPost.slides
                  const safeIdx = Math.max(0, Math.min(selectedSlideIdx, slides.length - 1))
                  const slide = slides[safeIdx]
                  return (
                    <>
                      {slide?.type === 'video' ? (
                        <video
                          src={slide.url}
                          poster={slide.poster}
                          controls
                          playsInline
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <img
                          src={slide?.url || DESTINATION_COVERS.defaultMountain}
                          alt={selectedPost.location}
                          referrerPolicy="no-referrer"
                          style={{
                            filter: FILTER_CSS[selectedPost.filter || 'original']?.css || 'none',
                          }}
                          className="w-full h-full object-cover"
                        />
                      )}
                      {slides.length > 1 && (
                        <>
                          {safeIdx > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedSlideIdx((i) => Math.max(0, i - 1))}
                              aria-label="Previous slide"
                              className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center cursor-pointer"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                          )}
                          {safeIdx < slides.length - 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedSlideIdx((i) => Math.min(slides.length - 1, i + 1))
                              }
                              aria-label="Next slide"
                              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center cursor-pointer"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          )}
                          <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/60 text-white text-[11px] font-bold tabular-nums">
                            {safeIdx + 1}/{slides.length}
                          </div>
                        </>
                      )}
                    </>
                  )
                })()}
              </div>

              {/* Caption + Likes */}
              <div className="p-4 space-y-2 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedPost.source === 'local-post') {
                        setPosts(togglePostLike(selectedPost.id))
                      } else {
                        void toggleRemoteSharedItemLike(
                          selectedPost.id,
                          selectedPost.likesCount
                        ).then(() => setLocalTick((t) => t + 1))
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 text-sm font-bold cursor-pointer ${
                      selectedPost.likedByMe ? 'text-rose-500' : 'text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <Heart className={`w-5 h-5 ${selectedPost.likedByMe ? 'fill-rose-500' : ''}`} />
                    <span className="tabular-nums">{selectedPost.likesCount}</span>
                  </button>

                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                    <MessageCircle className="w-5 h-5" />
                    <span>{selectedPost.comments.length}</span>
                  </span>
                </div>

                {selectedPost.title && (
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {selectedPost.title}
                  </h3>
                )}
                {selectedPost.caption && (
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    <span className="font-bold mr-1.5">{cleanHandle}</span>
                    {selectedPost.caption}
                  </p>
                )}
              </div>

              {/* Interactive Comments Cards */}
              <div className="p-4">
                <CommentCardsPanel
                  postAuthorHandle={`@${cleanHandle}`}
                  postAuthorUid={targetUser.uid}
                  postAuthorAvatar={targetUser.avatarUrl}
                  postCaption={selectedPost.caption}
                  postCreatedAt={selectedPost.createdAt}
                  comments={selectedPost.comments}
                  allowComments={selectedPost.allowComments}
                  isPostOwner={false}
                  viewerName={viewerProfile.fullName}
                  viewerHandle={`@${viewerProfile.username.replace(/^@/, '')}`}
                  viewerUid={viewerProfile.uid}
                  viewerAvatar={viewerProfile.avatarUrl}
                  compact
                  onAddComment={(text, replyToHandle) => {
                    const opts = {
                      authorUid: viewerProfile.uid,
                      authorAvatar: viewerProfile.avatarUrl,
                      replyToHandle,
                    }
                    const vHandle = `@${viewerProfile.username.replace(/^@/, '')}`
                    if (selectedPost.source === 'local-post') {
                      setPosts(
                        addPostComment(
                          selectedPost.id,
                          viewerProfile.fullName,
                          vHandle,
                          text,
                          opts
                        )
                      )
                    } else {
                      addRemoteSharedItemComment(
                        selectedPost.id,
                        viewerProfile.fullName,
                        vHandle,
                        text,
                        opts
                      )
                      setLocalTick((t) => t + 1)
                    }
                  }}
                  onLikeComment={(commentId: string) => {
                    if (selectedPost.source === 'local-post') {
                      setPosts(togglePostCommentLike(selectedPost.id, commentId))
                    } else {
                      toggleRemoteSharedCommentLike(selectedPost.id, commentId)
                      setLocalTick((t) => t + 1)
                    }
                  }}
                  onDeleteComment={(commentId: string) => {
                    if (selectedPost.source === 'local-post') {
                      setPosts(deletePostComment(selectedPost.id, commentId))
                    } else {
                      deleteRemoteSharedComment(selectedPost.id, commentId)
                      setLocalTick((t) => t + 1)
                    }
                  }}
                  onReportComment={(comment) => {
                    if (!comment.authorUid) return
                    setReportTarget({
                      targetType: 'comment',
                      targetId: comment.id,
                      targetUid: comment.authorUid,
                      parentContextId: selectedPost.id,
                      displayLabel: `Comment by ${comment.authorHandle || comment.authorName}`,
                    })
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      <ReportModal
        open={Boolean(reportTarget)}
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onSubmitted={(res) => {
          showToast(res.duplicate ? 'Report already submitted' : 'Report submitted confidentially')
        }}
      />

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold shadow-xl">
          {toast}
        </div>
      )}
    </div>
  )
}
