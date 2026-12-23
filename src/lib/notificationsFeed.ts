import { loadFeedPosts, loadReels } from './createStore'
import { DESTINATION_COVERS } from './destinationCovers'
import {
  isAuthorFollowedOrFriend,
  isSeedTravelerUid,
  loadLocalFollowState,
  type FollowUserEntry,
} from './followList'
import { loadLocalFriendsList, loadSharedCompletedTrips } from './sharedFeed'
import type { TripBuddyInvite } from './tripBuddies'

export type ActivityNotificationKind =
  | 'trip_invite'
  | 'trip_accepted'
  | 'trip_declined'
  | 'follow'
  | 'like'
  | 'comment'

export interface ActivityNotificationItem {
  id: string
  kind: ActivityNotificationKind
  actorUid?: string
  actorName: string
  actorUsername: string
  actorAvatar?: string
  message: string
  previewText?: string
  thumbnailUrl?: string
  timestampMs: number
  isRead: boolean
  invite?: TripBuddyInvite
  followUser?: FollowUserEntry
  routeTarget?: string
}

const READ_STORAGE_PREFIX = 'travelmate_notif_read_v1_'

export function loadReadNotificationIds(uid?: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${READ_STORAGE_PREFIX}${uid || 'guest'}`)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set()
  } catch {
    return new Set()
  }
}

export function markNotificationsRead(uid: string | undefined, ids: string[]): Set<string> {
  const existing = loadReadNotificationIds(uid)
  for (const id of ids) {
    if (id) existing.add(id)
  }
  try {
    localStorage.setItem(
      `${READ_STORAGE_PREFIX}${uid || 'guest'}`,
      JSON.stringify(Array.from(existing).slice(-250))
    )
    window.dispatchEvent(new Event('travelmate_notifications_updated'))
  } catch {}
  return existing
}

export function buildActivityNotifications({
  viewerUid,
  viewerHandle,
  incomingInvites,
  sentAccepted,
  readIds,
  followers,
}: {
  viewerUid?: string
  viewerHandle?: string
  incomingInvites: TripBuddyInvite[]
  sentAccepted: TripBuddyInvite[]
  readIds: Set<string>
  followers?: FollowUserEntry[]
}): ActivityNotificationItem[] {
  const items: ActivityNotificationItem[] = []
  const now = Date.now()
  const cleanViewerHandle = String(viewerHandle || '')
    .replace(/^@+/, '')
    .toLowerCase()

  // 1. Live Firestore Trip Buddy Invitations
  for (const inv of incomingInvites) {
    const id = `invite_${inv.id}`
    items.push({
      id,
      kind: 'trip_invite',
      actorUid: inv.senderUid,
      actorName: inv.senderName,
      actorUsername: inv.senderUsername,
      actorAvatar: inv.senderAvatarUrl,
      message: `invited you to join "${inv.tripTitle}"`,
      previewText: `${inv.routeSummary || inv.tripDestination} · ${inv.durationDays || 1} Days`,
      thumbnailUrl: inv.coverUrl || DESTINATION_COVERS.defaultMountain,
      timestampMs: inv.createdAtMs || now,
      isRead: inv.status !== 'pending' && readIds.has(id),
      invite: inv,
      routeTarget:
        inv.status === 'accepted'
          ? `/trip/${encodeURIComponent(inv.acceptedTripId || inv.tripId)}`
          : undefined,
    })
  }

  // 2. Sent Trip Invites Accepted or Declined
  for (const inv of sentAccepted) {
    const isDeclined = inv.status === 'declined'
    const id = `${isDeclined ? 'declined' : 'accepted'}_${inv.id}`
    items.push({
      id,
      kind: isDeclined ? 'trip_declined' : 'trip_accepted',
      actorUid: inv.recipientUid,
      actorName: inv.recipientName,
      actorUsername: inv.recipientUsername,
      actorAvatar: inv.recipientAvatarUrl,
      message: isDeclined
        ? `declined your invite to "${inv.tripTitle}"`
        : `accepted your invite to "${inv.tripTitle}"`,
      thumbnailUrl: inv.coverUrl || DESTINATION_COVERS.defaultMountain,
      timestampMs: inv.updatedAtMs || inv.createdAtMs || now - 3600_000,
      isRead: readIds.has(id),
      invite: inv,
      routeTarget: `/trip/${encodeURIComponent(inv.tripId)}/buddies`,
    })
  }

  // 3. Followers on TravelMate
  const followState = loadLocalFollowState(viewerUid)
  const followersPool = [...(followers ?? followState.followers)]
    .filter((f) => f.uid && !isSeedTravelerUid(f.uid) && !f.isPublicFigure)
    .sort((a, b) => {
      const bMs = b.updatedAtMs || (b.createdAt ? new Date(b.createdAt).getTime() : 0) || 0
      const aMs = a.updatedAtMs || (a.createdAt ? new Date(a.createdAt).getTime() : 0) || 0
      return bMs - aMs
    })

  followersPool.slice(0, 30).forEach((follower, idx) => {
    const createdMs = follower.createdAt ? new Date(follower.createdAt).getTime() : 0
    const validCreatedMs = Number.isFinite(createdMs) && createdMs > 0 ? createdMs : 0
    const updatedMs =
      follower.updatedAtMs && Number.isFinite(follower.updatedAtMs) && follower.updatedAtMs > 0
        ? follower.updatedAtMs
        : 0
    const ts = updatedMs || validCreatedMs || now - (idx + 1) * 4 * 3600_000
    const idSuffix = validCreatedMs ? `_${Math.floor(validCreatedMs / 1000)}` : ''
    const id = `follow_${follower.uid}${idSuffix}`
    items.push({
      id,
      kind: 'follow',
      actorUid: follower.uid,
      actorName: follower.fullName,
      actorUsername: follower.username,
      actorAvatar: follower.avatarUrl,
      message: 'started following your journeys',
      previewText: follower.location || undefined,
      timestampMs: ts,
      isRead: readIds.has(id),
      followUser: follower,
      routeTarget: `/user/${encodeURIComponent(follower.uid)}`,
    })
  })

  // 4. Comments & Engagement on User-Owned / Community Posts & Trips
  const posts = loadFeedPosts()
  const reels = loadReels()
  const sharedTrips = loadSharedCompletedTrips()

  const isOwned = (authorId?: string, handle?: string) => {
    const clean = String(handle || '')
      .replace(/^@+/, '')
      .toLowerCase()
    return (
      (viewerUid && authorId === viewerUid) ||
      (cleanViewerHandle && clean === cleanViewerHandle)
    )
  }

  const localFriends = loadLocalFriendsList()

  for (const p of posts) {
    const ownerItem = p.isUserCreated || isOwned(p.authorId, p.authorHandle)
    const inCircle = isAuthorFollowedOrFriend(
      { uid: p.authorId, username: p.authorHandle },
      localFriends,
      followState.following
    )
    const comments = Array.isArray(p.comments) ? p.comments : []
    for (const c of comments.slice(-2)) {
      const commenterHandle = String(c.authorHandle || '').replace(/^@+/, '').toLowerCase()
      if (cleanViewerHandle && commenterHandle === cleanViewerHandle) continue
      if (!ownerItem && !inCircle) continue
      const id = `comment_post_${p.id}_${c.id}`
      const ts = new Date(c.createdAt || p.createdAt).getTime()
      items.push({
        id,
        kind: 'comment',
        actorUid: c.authorUid,
        actorName: c.authorName,
        actorUsername: c.authorHandle.replace(/^@+/, ''),
        actorAvatar: c.authorAvatar,
        message: ownerItem ? 'commented on your post' : `replied on ${p.location}`,
        previewText: c.text,
        thumbnailUrl: p.photos?.[0] || p.mediaSlides?.[0]?.url || DESTINATION_COVERS.defaultMountain,
        timestampMs: Number.isFinite(ts) ? ts : now - 6 * 3600_000,
        isRead: readIds.has(id),
        routeTarget: '/home',
      })
    }

    if (ownerItem && p.likesCount > 0) {
      const id = `like_post_${p.id}`
      const ts = new Date(p.createdAt).getTime()
      items.push({
        id,
        kind: 'like',
        actorName: `${p.likesCount} traveler${p.likesCount === 1 ? '' : 's'}`,
        actorUsername: 'travelmate',
        actorAvatar: p.photos?.[0] || DESTINATION_COVERS.defaultMountain,
        message: `liked your post from ${p.location}`,
        thumbnailUrl: p.photos?.[0] || DESTINATION_COVERS.defaultMountain,
        timestampMs: Number.isFinite(ts) ? ts : now - 12 * 3600_000,
        isRead: readIds.has(id),
        routeTarget: '/home',
      })
    }
  }

  for (const r of reels) {
    const ownerItem = r.isUserCreated || isOwned(r.authorId, r.authorHandle)
    if (ownerItem && r.likesCount > 0) {
      const id = `like_reel_${r.id}`
      const ts = new Date(r.createdAt).getTime()
      items.push({
        id,
        kind: 'like',
        actorName: `${r.likesCount} traveler${r.likesCount === 1 ? '' : 's'}`,
        actorUsername: 'travelmate',
        actorAvatar: r.frames?.[0] || DESTINATION_COVERS.ladakh,
        message: `liked your reel "${r.title}"`,
        thumbnailUrl: r.frames?.[0] || DESTINATION_COVERS.ladakh,
        timestampMs: Number.isFinite(ts) ? ts : now - 18 * 3600_000,
        isRead: readIds.has(id),
        routeTarget: `/reels/${encodeURIComponent(r.id)}`,
      })
    }
  }

  for (const t of sharedTrips) {
    const ownerItem = t.isUserCreated || isOwned(t.authorId, t.authorHandle)
    const inCircle = isAuthorFollowedOrFriend(
      { uid: t.authorId, username: t.authorHandle },
      localFriends,
      followState.following
    )
    const comments = Array.isArray(t.comments) ? t.comments : []
    for (const c of comments.slice(-1)) {
      const commenterHandle = String(c.authorHandle || '').replace(/^@+/, '').toLowerCase()
      if (cleanViewerHandle && commenterHandle === cleanViewerHandle) continue
      if (!ownerItem && !inCircle) continue
      const id = `comment_trip_${t.id}_${c.id}`
      const ts = new Date(c.createdAt || t.createdAt).getTime()
      items.push({
        id,
        kind: 'comment',
        actorUid: c.authorUid,
        actorName: c.authorName,
        actorUsername: c.authorHandle.replace(/^@+/, ''),
        actorAvatar: c.authorAvatar,
        message: `commented on "${t.title}"`,
        previewText: c.text,
        thumbnailUrl: t.photos?.[0] || DESTINATION_COVERS.ladakh,
        timestampMs: Number.isFinite(ts) ? ts : now - 24 * 3600_000,
        isRead: readIds.has(id),
        routeTarget: '/home',
      })
    }
  }

  return items.sort((a, b) => b.timestampMs - a.timestampMs)
}
