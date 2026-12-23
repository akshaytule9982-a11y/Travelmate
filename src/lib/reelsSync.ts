import type { CreatedReel, ReelCategory } from './createStore'
import { DESTINATION_COVERS } from './destinationCovers'
import {
  fetchSharedFeedFromFirestore,
  getSharedItemLocalInteraction,
  type FirestoreSharedFeedDoc,
} from './sharedFeed'

const REEL_CATEGORIES: ReelCategory[] = [
  'Mountains',
  'Beaches',
  'Temples',
  'City Life',
  'Food',
  'Wildlife',
  'Adventure',
]

function inferReelCategory(docItem: FirestoreSharedFeedDoc): ReelCategory {
  const hay = [
    docItem.title || '',
    docItem.location || '',
    docItem.caption || '',
    ...(docItem.hashtags || []),
  ]
    .join(' ')
    .toLowerCase()

  if (/(temple|kedarnath|badrinath|shrine|ghat|varanasi|spiritual|sacred)/.test(hay)) {
    return 'Temples'
  }
  if (/(beach|goa|coast|island|sea|ocean|amalfi|palolem|bali|maldives)/.test(hay)) {
    return 'Beaches'
  }
  if (/(food|cafe|coffee|espresso|ramen|street\s*food|cuisine|meal|bakery)/.test(hay)) {
    return 'Food'
  }
  if (/(wildlife|safari|forest|jungle|tiger|oryx|elephant|bird|national\s*park)/.test(hay)) {
    return 'Wildlife'
  }
  if (/(city|tokyo|shinjuku|dubai|paris|london|night|skyline|metro|street)/.test(hay)) {
    return 'City Life'
  }
  if (/(trek|hike|camp|raft|climb|express|rail|bike|road\s*trip|adventure)/.test(hay)) {
    return 'Adventure'
  }
  return REEL_CATEGORIES[0]
}

export function mapSharedDocToReel(
  docItem: FirestoreSharedFeedDoc,
  localMatch?: CreatedReel
): CreatedReel {
  const inter = getSharedItemLocalInteraction(docItem.id)
  const isVideo =
    Array.isArray(docItem.mediaTypes) && docItem.mediaTypes[0] === 'video'
  const frames =
    docItem.mediaUrls && docItem.mediaUrls.length > 0
      ? docItem.mediaUrls
      : docItem.previewData
        ? [docItem.previewData]
        : [DESTINATION_COVERS.defaultMountain]

  const remoteLiked = inter.likedByMe
  const mergedLikes = Math.max(
    0,
    docItem.likesCount + (remoteLiked && docItem.likesCount === 0 ? 1 : 0)
  )

  return {
    id: docItem.id,
    authorId: docItem.authorUid,
    authorName: docItem.authorName || 'Traveler',
    authorHandle: `@${String(docItem.authorUsername || 'traveler').replace(/^@+/, '')}`,
    authorAvatar: docItem.authorAvatarUrl || localMatch?.authorAvatar,
    title: docItem.title || localMatch?.title || '',
    caption: docItem.caption || localMatch?.caption || '',
    location:
      docItem.location && docItem.location !== 'Worldwide' && docItem.location !== 'On the road'
        ? docItem.location
        : localMatch?.location || '',
    category: localMatch?.category || inferReelCategory(docItem),
    hashtags: Array.isArray(docItem.hashtags) ? docItem.hashtags : localMatch?.hashtags || [],
    taggedPeople:
      docItem.taggedHandles && docItem.taggedHandles.length > 0
        ? docItem.taggedHandles
        : localMatch?.taggedPeople || [],
    mediaType: localMatch?.mediaType || (isVideo ? 'video' : 'photo-reel'),
    videoIdbKey: localMatch?.videoIdbKey,
    coverFrame: localMatch?.coverFrame,
    frames: localMatch?.frames && localMatch.frames.length > 0 ? localMatch.frames : frames,
    filter: localMatch?.filter || 'original',
    durationSec: localMatch?.durationSec || 20,
    trimStartSec: localMatch?.trimStartSec || 0,
    trimEndSec: localMatch?.trimEndSec || 20,
    music: localMatch?.music || docItem.music,
    audience: docItem.audience === 'Friends' ? 'Friends' : 'Public',
    allowComments:
      typeof inter.allowCommentsOverride === 'boolean'
        ? inter.allowCommentsOverride
        : localMatch
          ? localMatch.allowComments
          : docItem.allowComments !== false,
    likesCount: mergedLikes,
    likedByMe: Boolean(localMatch?.likedByMe || remoteLiked),
    bookmarked: Boolean(localMatch?.bookmarked || inter.bookmarked),
    followed: Boolean(localMatch?.followed),
    comments:
      inter.extraComments.length > 0
        ? inter.extraComments
        : localMatch?.comments || [],
    createdAt: localMatch?.createdAt || docItem.createdAt,
    isUserCreated: Boolean(localMatch?.isUserCreated),
    isRemoteShared: true,
    allowedFriendUids: docItem.allowedFriendUids || [],
  }
}

export async function loadRemoteReelsForViewer(
  viewerUid?: string
): Promise<FirestoreSharedFeedDoc[]> {
  if (!viewerUid || viewerUid === 'guest') return []
  const docs = await fetchSharedFeedFromFirestore(viewerUid)
  return docs.filter((d) => d.itemType === 'reel')
}

export function mergeLocalAndRemoteReels(
  localReels: CreatedReel[],
  remoteDocs: FirestoreSharedFeedDoc[],
  viewerUid?: string
): CreatedReel[] {
  const localById = new Map<string, CreatedReel>()
  for (const r of localReels) {
    localById.set(r.id, r)
  }

  const merged = new Map<string, CreatedReel>()

  // Include all local reels first (keeping user's private/local creations & video blobs)
  for (const r of localReels) {
    const inter = getSharedItemLocalInteraction(r.id)
    merged.set(r.id, {
      ...r,
      bookmarked: Boolean(r.bookmarked || inter.bookmarked),
    })
  }

  // Merge remote Firestore reels (respecting audience visibility)
  for (const docItem of remoteDocs) {
    if (docItem.itemType !== 'reel') continue
    const isOwner = Boolean(viewerUid && docItem.authorUid === viewerUid)
    const canSee =
      isOwner ||
      docItem.audience === 'Public' ||
      (docItem.audience === 'Friends' &&
        Boolean(viewerUid && (docItem.allowedFriendUids || []).includes(viewerUid)))
    if (!canSee) continue
    const localMatch = localById.get(docItem.id)
    merged.set(docItem.id, mapSharedDocToReel(docItem, localMatch))
  }

  return Array.from(merged.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  )
}

export function getAllSavedReels(
  localReels: CreatedReel[],
  remoteDocs: FirestoreSharedFeedDoc[],
  viewerUid?: string
): CreatedReel[] {
  return mergeLocalAndRemoteReels(localReels, remoteDocs, viewerUid).filter((r) =>
    Boolean(r.bookmarked)
  )
}

export function isReelOwnedByViewer(
  reel: CreatedReel,
  viewerUid?: string
): boolean {
  if (reel.isUserCreated) return true
  if (viewerUid && viewerUid !== 'guest' && reel.authorId === viewerUid) return true
  return false
}

export function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopy(text))
  }
  return Promise.resolve(fallbackCopy(text))
}

function fallbackCopy(text: string): boolean {
  if (typeof document === 'undefined') return false
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}
