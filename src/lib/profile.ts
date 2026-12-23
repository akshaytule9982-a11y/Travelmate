export {
  getProfileStats,
  checkAndUnlockBadges,
  groupTripsByYear,
  deleteUserTrip,
  type ProfileStats,
} from './profileStats'
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { SEED_BADGES, type BadgeRecord } from '../services/badges'
import {
  BLUEPRINT_LIMITS,
  OperationType,
  auth,
  db,
  handleFirestoreError,
} from './firebase'
import {
  fetchProfileMedia,
  invalidateProfileMediaCache,
  isSafeImageDataUri,
  sanitizeProfileImageForDisplay,
  sanitizeStoredPhotoUrl,
  saveProfileMedia,
} from './profileMedia'
import {
  getDocPreferServer,
  hashEmailSha256,
  isFirebaseAccountEligibleForFirestore,
  isOfflineError,
  sanitizeUsername,
  waitForUserSync,
} from './userSync'

export interface UserProfileData {
  id: string
  full_name: string
  username: string
  bio: string
  location: string
  avatar_url: string
  cover_url: string
  interests: string[]
}

const PROFILE_STORAGE_PREFIX = 'travelmate_profile_v1'
const USER_BADGES_STORAGE_KEY = 'travelmate_user_badges_v1'

function getStorageKey(userId: string): string {
  return userId && userId !== 'guest'
    ? `${PROFILE_STORAGE_PREFIX}_${userId}`
    : PROFILE_STORAGE_PREFIX
}

function getBadgesStorageKey(userId: string): string {
  return userId && userId !== 'guest'
    ? `${USER_BADGES_STORAGE_KEY}_${userId}`
    : USER_BADGES_STORAGE_KEY
}

function sanitizeInterests(items?: string[]): string[] {
  if (!Array.isArray(items)) return ['Mountains', 'Temples', 'Food']
  return items
    .map(x => String(x || '').trim().slice(0, BLUEPRINT_LIMITS.interestItemMax))
    .filter(Boolean)
    .slice(0, BLUEPRINT_LIMITS.interestsMax)
}

function safeFirestoreUrl(url?: string): string {
  return sanitizeStoredPhotoUrl(url)
}

export function getDefaultProfile(userId = 'guest', email?: string, name?: string): UserProfileData {
  const localRaw = (() => {
    try {
      const s = localStorage.getItem(getStorageKey(userId))
      return s ? JSON.parse(s) : null
    } catch {
      return null
    }
  })()

  const fallbackName = (name || (email ? email.split('@')[0] : 'Traveler')).slice(
    0,
    BLUEPRINT_LIMITS.fullNameMax
  )
  const fallbackUsername = sanitizeUsername(fallbackName, userId)

  const safeAvatar =
    localRaw?.avatar_url && !String(localRaw.avatar_url).includes('pravatar.cc')
      ? localRaw.avatar_url
      : ''
  const safeCover =
    localRaw?.cover_url && !String(localRaw.cover_url).includes('images.unsplash.com/photo-1506905925346')
      ? localRaw.cover_url
      : ''

  return {
    id: userId,
    full_name: localRaw?.full_name || fallbackName,
    username: localRaw?.username || fallbackUsername,
    bio: typeof localRaw?.bio === 'string' ? localRaw.bio : '',
    location: typeof localRaw?.location === 'string' ? localRaw.location : '',
    avatar_url: safeAvatar,
    cover_url: safeCover,
    interests:
      Array.isArray(localRaw?.interests) && localRaw.interests.length > 0
        ? sanitizeInterests(localRaw.interests)
        : ['Mountains', 'Temples', 'Food'],
  }
}

export async function loadUserProfile(fallbackUser?: {
  id: string
  email?: string
  user_metadata?: any
}): Promise<{
  userId: string
  profile: UserProfileData
}> {
  const fbUser = auth.currentUser
  const activeId = fbUser?.uid || fallbackUser?.id || 'guest'
  const email = fbUser?.email || fallbackUser?.email
  const metaName =
    fbUser?.displayName || fallbackUser?.user_metadata?.full_name || fallbackUser?.user_metadata?.name
  const localFallback = getDefaultProfile(activeId, email, metaName)

  if (fbUser && isFirebaseAccountEligibleForFirestore(fbUser) && BLUEPRINT_LIMITS.idPattern.test(fbUser.uid)) {
    const userPath = `users/${fbUser.uid}`
    try {
      await waitForUserSync(fbUser.uid)
      const [snap, media] = await Promise.all([
        getDocPreferServer(doc(db, 'users', fbUser.uid)),
        fetchProfileMedia(fbUser.uid),
      ])
      if (snap && snap.exists()) {
        const data = snap.data()
        const serverAvatarUrl = sanitizeProfileImageForDisplay(
          typeof data.avatarUrl === 'string' ? data.avatarUrl : ''
        )
        const serverCoverUrl = sanitizeProfileImageForDisplay(
          typeof data.coverUrl === 'string' ? data.coverUrl : ''
        )
        const merged: UserProfileData = {
          id: fbUser.uid,
          full_name: String(data.fullName || localFallback.full_name).slice(0, BLUEPRINT_LIMITS.fullNameMax),
          username: String(data.username || localFallback.username).slice(0, BLUEPRINT_LIMITS.usernameMax),
          bio: typeof data.bio === 'string' ? data.bio : localFallback.bio,
          location: typeof data.location === 'string' ? data.location : localFallback.location,
          avatar_url: serverAvatarUrl || media.avatarData || '',
          cover_url: serverCoverUrl || media.coverData || '',
          interests: Array.isArray(data.interests)
            ? sanitizeInterests(data.interests)
            : localFallback.interests,
        }
        try {
          localStorage.setItem(getStorageKey(fbUser.uid), JSON.stringify(merged))
        } catch {}
        return { userId: fbUser.uid, profile: merged }
      }
    } catch (error) {
      if (!isOfflineError(error)) {
        handleFirestoreError(error, OperationType.GET, userPath)
      }
    }

    // Fallback with Google photoURL only when Firestore doc does not exist yet
    if (fbUser.photoURL && !localFallback.avatar_url) {
      localFallback.avatar_url = fbUser.photoURL
    }
  }

  return { userId: activeId, profile: localFallback }
}

export async function saveUserProfile(
  userId: string,
  updates: Partial<UserProfileData>
): Promise<UserProfileData> {
  const fbUser = auth.currentUser
  const activeId = fbUser?.uid || userId || 'guest'
  const current = getDefaultProfile(activeId, fbUser?.email || undefined, fbUser?.displayName || undefined)

  const sanitizedFullName = String(updates.full_name ?? current.full_name ?? 'Traveler')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.fullNameMax) || 'Traveler'
  const sanitizedUsername = sanitizeUsername(
    String(updates.username ?? current.username ?? 'traveler'),
    activeId
  )
  const sanitizedBio = String(updates.bio ?? current.bio ?? '').slice(0, BLUEPRINT_LIMITS.bioMax)
  const sanitizedLocation = String(updates.location ?? current.location ?? '').slice(
    0,
    BLUEPRINT_LIMITS.locationMax
  )
  const sanitizedInterests = sanitizeInterests(updates.interests ?? current.interests)

  const next: UserProfileData = {
    ...current,
    ...updates,
    id: activeId,
    full_name: sanitizedFullName,
    username: sanitizedUsername,
    bio: sanitizedBio,
    location: sanitizedLocation,
    interests: sanitizedInterests,
  }

  try {
    localStorage.setItem(getStorageKey(activeId), JSON.stringify(next))
    window.dispatchEvent(new Event('travelmate_profile_updated'))
  } catch {}

  if (fbUser && isFirebaseAccountEligibleForFirestore(fbUser) && BLUEPRINT_LIMITS.idPattern.test(fbUser.uid)) {
    const userPath = `users/${fbUser.uid}`
    const userRef = doc(db, 'users', fbUser.uid)
    const nextAvatarUrl = safeFirestoreUrl(next.avatar_url)
    const nextCoverUrl = safeFirestoreUrl(next.cover_url)
    const nextAvatarData = isSafeImageDataUri(next.avatar_url, BLUEPRINT_LIMITS.avatarDataMax)
      ? next.avatar_url.trim()
      : ''
    const nextCoverData = isSafeImageDataUri(next.cover_url, BLUEPRINT_LIMITS.coverDataMax)
      ? next.cover_url.trim()
      : ''

    const firestorePayload = {
      fullName: sanitizedFullName,
      username: sanitizedUsername,
      bio: sanitizedBio,
      location: sanitizedLocation,
      avatarUrl: nextAvatarUrl,
      coverUrl: nextCoverUrl,
      interests: sanitizedInterests,
      updatedAt: serverTimestamp(),
    }

    try {
      await waitForUserSync(fbUser.uid)
      const existingSnap = await getDocPreferServer(userRef)
      if (!existingSnap) {
        return next
      }
      if (existingSnap.exists()) {
        await updateDoc(userRef, firestorePayload)
      } else {
        await setDoc(userRef, {
          uid: fbUser.uid,
          ...firestorePayload,
          createdAt: serverTimestamp(),
        })
      }

      const dirRef = doc(db, 'travelerDirectory', fbUser.uid)
      const dirSnap = await getDocPreferServer(dirRef)
      const dirPayload = {
        fullName: sanitizedFullName,
        username: sanitizedUsername,
        usernameLower: sanitizedUsername.toLowerCase(),
        fullNameLower: sanitizedFullName.toLowerCase(),
        avatarUrl: nextAvatarUrl,
        coverUrl: nextCoverUrl,
        location: sanitizedLocation,
        isDiscoverable: true,
        updatedAt: serverTimestamp(),
      }
      if (dirSnap && dirSnap.exists()) {
        await updateDoc(dirRef, dirPayload)
      } else if (dirSnap) {
        await setDoc(dirRef, {
          uid: fbUser.uid,
          ...dirPayload,
          createdAt: serverTimestamp(),
        })
      }

      if (updates.avatar_url !== undefined || updates.cover_url !== undefined) {
        await saveProfileMedia(fbUser.uid, {
          ...(updates.avatar_url !== undefined ? { avatarData: nextAvatarData } : {}),
          ...(updates.cover_url !== undefined ? { coverData: nextCoverData } : {}),
        })
        invalidateProfileMediaCache(fbUser.uid)
        window.dispatchEvent(new Event('travelmate_profile_updated'))
      }

      if (fbUser.email && typeof crypto !== 'undefined' && crypto.subtle) {
        const emailHash = await hashEmailSha256(fbUser.email)
        if (/^[a-f0-9]{64}$/.test(emailHash)) {
          const lookupRef = doc(db, 'emailLookup', emailHash)
          const lookupSnap = await getDocPreferServer(lookupRef)
          if (lookupSnap && lookupSnap.exists()) {
            await updateDoc(lookupRef, {
              fullName: sanitizedFullName,
              username: sanitizedUsername,
              avatarUrl: nextAvatarUrl,
              updatedAt: serverTimestamp(),
            })
          }
        }
      }
    } catch (error) {
      if (!isOfflineError(error)) {
        handleFirestoreError(error, OperationType.WRITE, userPath)
      }
    }

    if (updates.username !== undefined) {
      try {
        const idToken = await fbUser.getIdToken()
        await fetch('/api/auth/sync-username', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ username: sanitizedUsername }),
        })
      } catch {
        // Non-fatal if server sync is temporarily unavailable
      }
    }
  }

  return next
}

export async function loadEarnedBadges(userId: string): Promise<Array<BadgeRecord & { earned_at?: string }>> {
  const resultMap = new Map<string, BadgeRecord & { earned_at?: string }>()

  try {
    const raw = localStorage.getItem(getBadgesStorageKey(userId))
    const earnedLocal: Record<string, string> = raw ? JSON.parse(raw) : {}
    for (const b of SEED_BADGES) {
      if (earnedLocal[b.code] && !resultMap.has(b.code)) {
        resultMap.set(b.code, { ...b, earned_at: earnedLocal[b.code] })
      }
    }
  } catch {}

  return Array.from(resultMap.values())
}
