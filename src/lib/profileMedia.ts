import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { DESTINATION_COVERS } from './destinationCovers'
import { BLUEPRINT_LIMITS, auth, db } from './firebase'
import {
  getDocPreferServer,
  isFirebaseAccountEligibleForFirestore,
  isOfflineError,
} from './userSync'

export const DEFAULT_COVER_PHOTO = DESTINATION_COVERS.defaultMountain

export const DEFAULT_PROFILE_AVATAR =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">
      <rect width="128" height="128" rx="64" fill="#E2E8F0"/>
      <circle cx="64" cy="48" r="22" fill="#94A3B8"/>
      <path d="M24 112c4-22 20-34 40-34s36 12 40 34" fill="#94A3B8"/>
    </svg>`
  )

const BASE64_IMAGE_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/

export function isSafeImageDataUri(value?: string | null, maxLen = BLUEPRINT_LIMITS.coverDataMax): boolean {
  const val = String(value || '').trim()
  return Boolean(val && val.length <= maxLen && BASE64_IMAGE_RE.test(val))
}

export function isSafeProfilePhotoUrl(value?: string | null): boolean {
  const val = String(value || '').trim()
  if (!val || val.startsWith('data:') || val.length > BLUEPRINT_LIMITS.urlMax) return false
  if (val.startsWith('https://') || val.startsWith('http://')) return true
  if (val.startsWith('/') && !val.startsWith('//')) return true
  return false
}

export function sanitizeStoredPhotoUrl(value?: string | null): string {
  const val = String(value || '').trim()
  return isSafeProfilePhotoUrl(val) ? val : ''
}

export function sanitizeProfileImageForDisplay(value?: string | null): string {
  const val = String(value || '').trim()
  if (!val) return ''
  if (isSafeProfilePhotoUrl(val)) return val
  if (isSafeImageDataUri(val, BLUEPRINT_LIMITS.coverDataMax)) return val
  return ''
}

export interface ProfileMediaRecord {
  avatarData: string
  coverData: string
}

const mediaCache = new Map<string, { value: ProfileMediaRecord; fetchedAt: number }>()
const MEDIA_CACHE_TTL_MS = 60_000

export function invalidateProfileMediaCache(uid?: string): void {
  if (uid) {
    mediaCache.delete(uid)
  } else {
    mediaCache.clear()
  }
}

export async function fetchProfileMedia(
  uid?: string | null,
  options?: { forceRefresh?: boolean }
): Promise<ProfileMediaRecord> {
  const empty: ProfileMediaRecord = { avatarData: '', coverData: '' }
  const cleanUid = String(uid || '').trim()
  if (!cleanUid || !BLUEPRINT_LIMITS.idPattern.test(cleanUid)) return empty

  const cached = mediaCache.get(cleanUid)
  if (!options?.forceRefresh && cached && Date.now() - cached.fetchedAt < MEDIA_CACHE_TTL_MS) {
    return cached.value
  }

  const fbUser = auth.currentUser
  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) {
    return cached?.value ?? empty
  }

  try {
    const snap = await getDocPreferServer(doc(db, 'profileMedia', cleanUid))
    if (!snap || !snap.exists()) {
      mediaCache.set(cleanUid, { value: empty, fetchedAt: Date.now() })
      return empty
    }
    const d = snap.data()
    const rawAvatar = typeof d?.avatarData === 'string' ? d.avatarData : ''
    const rawCover = typeof d?.coverData === 'string' ? d.coverData : ''
    const value: ProfileMediaRecord = {
      avatarData: isSafeImageDataUri(rawAvatar, BLUEPRINT_LIMITS.avatarDataMax) ? rawAvatar : '',
      coverData: isSafeImageDataUri(rawCover, BLUEPRINT_LIMITS.coverDataMax) ? rawCover : '',
    }
    mediaCache.set(cleanUid, { value, fetchedAt: Date.now() })
    return value
  } catch (err) {
    if (!isOfflineError(err)) {
      mediaCache.set(cleanUid, { value: empty, fetchedAt: Date.now() })
    }
    return empty
  }
}

export async function saveProfileMedia(
  uid: string,
  patch: { avatarData?: string; coverData?: string }
): Promise<void> {
  const fbUser = auth.currentUser
  if (
    !fbUser ||
    fbUser.uid !== uid ||
    !isFirebaseAccountEligibleForFirestore(fbUser) ||
    !BLUEPRINT_LIMITS.idPattern.test(uid)
  ) {
    return
  }

  const safePatch: { avatarData?: string; coverData?: string } = {}
  if (patch.avatarData !== undefined) {
    safePatch.avatarData =
      patch.avatarData === ''
        ? ''
        : isSafeImageDataUri(patch.avatarData, BLUEPRINT_LIMITS.avatarDataMax)
          ? patch.avatarData
          : ''
  }
  if (patch.coverData !== undefined) {
    safePatch.coverData =
      patch.coverData === ''
        ? ''
        : isSafeImageDataUri(patch.coverData, BLUEPRINT_LIMITS.coverDataMax)
          ? patch.coverData
          : ''
  }

  if (safePatch.avatarData === undefined && safePatch.coverData === undefined) {
    return
  }

  const mediaRef = doc(db, 'profileMedia', uid)
  try {
    const snap = await getDocPreferServer(mediaRef)
    if (!snap) return

    if (!snap.exists()) {
      if (!safePatch.avatarData && !safePatch.coverData) {
        mediaCache.set(uid, {
          value: { avatarData: '', coverData: '' },
          fetchedAt: Date.now(),
        })
        return
      }
      await setDoc(mediaRef, {
        uid,
        avatarData: safePatch.avatarData ?? '',
        coverData: safePatch.coverData ?? '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
      mediaCache.set(uid, {
        value: {
          avatarData: safePatch.avatarData ?? '',
          coverData: safePatch.coverData ?? '',
        },
        fetchedAt: Date.now(),
      })
    } else {
      const existing = snap.data()
      const nextAvatar =
        safePatch.avatarData !== undefined
          ? safePatch.avatarData
          : typeof existing?.avatarData === 'string'
            ? existing.avatarData
            : ''
      const nextCover =
        safePatch.coverData !== undefined
          ? safePatch.coverData
          : typeof existing?.coverData === 'string'
            ? existing.coverData
            : ''

      if (
        (existing?.avatarData || '') === nextAvatar &&
        (existing?.coverData || '') === nextCover
      ) {
        return
      }

      await updateDoc(mediaRef, {
        ...safePatch,
        updatedAt: serverTimestamp(),
      })
      mediaCache.set(uid, {
        value: { avatarData: nextAvatar, coverData: nextCover },
        fetchedAt: Date.now(),
      })
    }
  } catch (err) {
    if (!isOfflineError(err)) {
      console.warn('Could not sync profile media:', err)
    }
  }
}

export async function compressImageToDataUri(
  file: File,
  maxDimension: number,
  maxDataLength: number,
  initialQuality = 0.8
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file.')
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Failed to read image'))
    reader.readAsDataURL(file)
  })

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('Invalid image'))
    el.src = rawDataUrl
  })

  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  if (!w || !h) {
    throw new Error('Invalid image dimensions')
  }

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Could not process image')
  }

  const attempts = [
    { dim: maxDimension, quality: initialQuality },
    { dim: Math.round(maxDimension * 0.8), quality: 0.72 },
    { dim: Math.round(maxDimension * 0.65), quality: 0.62 },
    { dim: Math.round(maxDimension * 0.5), quality: 0.52 },
  ]

  let best = ''
  for (const attempt of attempts) {
    const scale = Math.min(1, attempt.dim / Math.max(w, h))
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const encoded = canvas.toDataURL('image/jpeg', attempt.quality)
    best = encoded
    if (encoded.length <= maxDataLength) {
      return encoded
    }
  }

  if (best && best.length <= maxDataLength) {
    return best
  }
  throw new Error('Selected image is too large. Please choose a smaller photo.')
}
