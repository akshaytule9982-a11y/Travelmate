import { User } from 'firebase/auth'
import {
  doc,
  getDoc,
  getDocFromCache,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentReference,
  type DocumentSnapshot,
} from 'firebase/firestore'
import { BLUEPRINT_LIMITS, OperationType, db, handleFirestoreError } from './firebase'

export type AppPermissionStatus = 'prompt' | 'granted' | 'denied'

export interface LocalUserPrivateState {
  username?: string
  phoneNumber?: string
  credentialSetupCompleted?: boolean
  credentialPromptDismissed?: boolean
  initialDetailsCompleted?: boolean
  permissionLocation?: AppPermissionStatus
  permissionMedia?: AppPermissionStatus
  permissionContacts?: AppPermissionStatus
}

const inFlightUserSync = new Map<string, Promise<void>>()
const syncedUserIds = new Set<string>()
const PRIVATE_STATE_PREFIX = 'travelmate_private_state_v1_'

export function sanitizeUsername(raw: string, uid: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '')
    .slice(0, BLUEPRINT_LIMITS.usernameMax)
  if (
    cleaned.length >= BLUEPRINT_LIMITS.usernameMin &&
    BLUEPRINT_LIMITS.usernamePattern.test(cleaned)
  ) {
    return cleaned
  }
  const suffix = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 8) || 'user'
  return `traveler_${suffix}`.slice(0, BLUEPRINT_LIMITS.usernameMax)
}

export function isFirebaseAccountEligibleForFirestore(fbUser: User | null | undefined): boolean {
  if (!fbUser) return false
  return !fbUser.isAnonymous
}

function isValidRuleUsername(raw?: string | null): raw is string {
  const val = String(raw || '').trim()
  return (
    val.length >= BLUEPRINT_LIMITS.usernameMin &&
    val.length <= BLUEPRINT_LIMITS.usernameMax &&
    BLUEPRINT_LIMITS.usernamePattern.test(val)
  )
}

async function resolveTokenEmailVerified(
  fbUser: User,
  forceRefresh = false
): Promise<{ claim: boolean | null; effective: boolean }> {
  const userFlag = Boolean(fbUser.emailVerified)
  try {
    let tokenResult = await fbUser.getIdTokenResult(forceRefresh)
    let claim =
      typeof tokenResult?.claims?.email_verified === 'boolean'
        ? tokenResult.claims.email_verified
        : null
    if (!forceRefresh && (claim === null || claim !== userFlag)) {
      tokenResult = await fbUser.getIdTokenResult(true)
      claim =
        typeof tokenResult?.claims?.email_verified === 'boolean'
          ? tokenResult.claims.email_verified
          : claim
    }
    return { claim, effective: claim !== null ? claim : userFlag }
  } catch {
    return { claim: null, effective: userFlag }
  }
}

export function readLocalPrivateState(uid?: string): LocalUserPrivateState {
  if (!uid) return {}
  try {
    const raw = localStorage.getItem(`${PRIVATE_STATE_PREFIX}${uid}`)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function writeLocalPrivateState(
  uid: string | undefined,
  patch: Partial<LocalUserPrivateState>
): LocalUserPrivateState {
  const current = readLocalPrivateState(uid)
  const merged: LocalUserPrivateState = { ...current }
  delete merged.phoneNumber
  ;(Object.keys(patch) as Array<keyof LocalUserPrivateState>).forEach((k) => {
    if (k !== 'phoneNumber' && patch[k] !== undefined) {
      ;(merged as any)[k] = patch[k]
    }
  })
  if (uid) {
    try {
      localStorage.setItem(`${PRIVATE_STATE_PREFIX}${uid}`, JSON.stringify(merged))
    } catch {}
  }
  return merged
}

export function isOfflineError(error: unknown): boolean {
  const code = String((error as any)?.code || '').toLowerCase()
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase()
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('could not reach cloud firestore') ||
    msg.includes('failed to get document because the client is offline')
  )
}

export async function getDocPreferServer(ref: DocumentReference): Promise<DocumentSnapshot | null> {
  try {
    return await getDoc(ref)
  } catch (error) {
    if (isOfflineError(error)) {
      try {
        return await getDocFromCache(ref)
      } catch {
        return null
      }
    }
    throw error
  }
}

export async function hashEmailSha256(rawEmail: string): Promise<string> {
  const normalized = rawEmail.trim().toLowerCase()
  if (!normalized) return ''
  const bytes = new TextEncoder().encode(normalized)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function safePublicAvatar(url?: string): string {
  const val = String(url || '').trim()
  if (!val || val.startsWith('data:') || val.length > BLUEPRINT_LIMITS.urlMax) return ''
  if (val.startsWith('https://') || val.startsWith('http://')) return val
  if (val.startsWith('/') && !val.startsWith('//')) return val
  return ''
}

function sanitizePermissionEnum(val: unknown): AppPermissionStatus | undefined {
  if (val === 'prompt' || val === 'granted' || val === 'denied') return val
  return undefined
}

export async function fetchUserPrivateInfo(fbUser: User): Promise<LocalUserPrivateState> {
  const cached = readLocalPrivateState(fbUser.uid)
  if (!isFirebaseAccountEligibleForFirestore(fbUser) || !BLUEPRINT_LIMITS.idPattern.test(fbUser.uid)) {
    return cached
  }
  try {
    const privateRef = doc(db, 'users', fbUser.uid, 'private', 'info')
    const snap = await getDocPreferServer(privateRef)
    if (snap && snap.exists()) {
      const d = snap.data()
      const merged = writeLocalPrivateState(fbUser.uid, {
        username: typeof d?.username === 'string' ? d.username : undefined,
        credentialSetupCompleted:
          typeof d?.credentialSetupCompleted === 'boolean' ? d.credentialSetupCompleted : undefined,
        credentialPromptDismissed:
          typeof d?.credentialPromptDismissed === 'boolean' ? d.credentialPromptDismissed : undefined,
        initialDetailsCompleted:
          typeof d?.initialDetailsCompleted === 'boolean' ? d.initialDetailsCompleted : undefined,
        permissionLocation: sanitizePermissionEnum(d?.permissionLocation),
        permissionMedia: sanitizePermissionEnum(d?.permissionMedia),
        permissionContacts: sanitizePermissionEnum(d?.permissionContacts),
      })
      return merged
    }
  } catch {
    // Offline or not yet created; return cached state safely
  }
  return cached
}

export async function updateUserPrivateInfo(
  fbUser: User | null | undefined,
  patch: Partial<LocalUserPrivateState> & { recordLogin?: boolean }
): Promise<LocalUserPrivateState> {
  const uid = fbUser?.uid
  const { recordLogin, ...statePatch } = patch
  const nextLocal = writeLocalPrivateState(uid, statePatch)

  if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser) || !BLUEPRINT_LIMITS.idPattern.test(fbUser.uid)) {
    return nextLocal
  }

  const privateRef = doc(db, 'users', fbUser.uid, 'private', 'info')
  const email = (fbUser.email || '').trim().slice(0, BLUEPRINT_LIMITS.emailMax)
  const phoneNumber = (statePatch.phoneNumber ?? fbUser.phoneNumber ?? '').trim().slice(0, 32)
  const isPhone = fbUser.providerData?.some((p) => p.providerId === 'phone') || (!email && Boolean(phoneNumber))
  const providerId = (fbUser.providerData?.[0]?.providerId || (isPhone ? 'phone' : 'google.com')).slice(0, 64)

  const validUsername = isValidRuleUsername(nextLocal.username)
    ? nextLocal.username.trim().slice(0, BLUEPRINT_LIMITS.usernameMax)
    : undefined

  try {
    const snap = await getDocPreferServer(privateRef)
    if (!snap) return nextLocal
    const { claim: tokenClaim, effective: tokenEmailVerified } =
      await resolveTokenEmailVerified(fbUser)

    if (!snap.exists()) {
      const createPayload: Record<string, any> = {
        uid: fbUser.uid,
        email,
        emailVerified: isPhone ? Boolean(fbUser.emailVerified) : tokenEmailVerified,
        providerId,
        ...(phoneNumber ? { phoneNumber } : {}),
        ...(validUsername ? { username: validUsername } : {}),
        ...(typeof nextLocal.credentialSetupCompleted === 'boolean'
          ? { credentialSetupCompleted: nextLocal.credentialSetupCompleted }
          : {}),
        ...(typeof nextLocal.credentialPromptDismissed === 'boolean'
          ? { credentialPromptDismissed: nextLocal.credentialPromptDismissed }
          : {}),
        ...(typeof nextLocal.initialDetailsCompleted === 'boolean'
          ? { initialDetailsCompleted: nextLocal.initialDetailsCompleted }
          : {}),
        ...(nextLocal.permissionLocation ? { permissionLocation: nextLocal.permissionLocation } : {}),
        ...(nextLocal.permissionMedia ? { permissionMedia: nextLocal.permissionMedia } : {}),
        ...(nextLocal.permissionContacts ? { permissionContacts: nextLocal.permissionContacts } : {}),
        lastLoginAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }
      await setDoc(privateRef, createPayload)
    } else {
      const updatePayload: Record<string, any> = {
        email,
        providerId,
        updatedAt: serverTimestamp(),
      }
      if (isPhone) {
        updatePayload.emailVerified = Boolean(fbUser.emailVerified)
      } else if (tokenClaim !== null) {
        updatePayload.emailVerified = tokenClaim
      }
      if (phoneNumber) updatePayload.phoneNumber = phoneNumber
      if (statePatch.username && isValidRuleUsername(statePatch.username)) {
        updatePayload.username = statePatch.username.trim().slice(0, BLUEPRINT_LIMITS.usernameMax)
      }
      if (typeof statePatch.credentialSetupCompleted === 'boolean') {
        updatePayload.credentialSetupCompleted = statePatch.credentialSetupCompleted
      }
      if (typeof statePatch.credentialPromptDismissed === 'boolean') {
        updatePayload.credentialPromptDismissed = statePatch.credentialPromptDismissed
      }
      if (typeof statePatch.initialDetailsCompleted === 'boolean') {
        updatePayload.initialDetailsCompleted = statePatch.initialDetailsCompleted
      }
      if (statePatch.permissionLocation) {
        updatePayload.permissionLocation = statePatch.permissionLocation
      }
      if (statePatch.permissionMedia) {
        updatePayload.permissionMedia = statePatch.permissionMedia
      }
      if (statePatch.permissionContacts) {
        updatePayload.permissionContacts = statePatch.permissionContacts
      }
      if (recordLogin) {
        updatePayload.lastLoginAt = serverTimestamp()
      }
      await updateDoc(privateRef, updatePayload)
    }
  } catch (err) {
    if (!isOfflineError(err)) {
      console.warn('Could not sync private user info update:', err)
    }
  }

  return nextLocal
}

async function runUserFirestoreSync(
  fbUser: User,
  options?: { initialUsername?: string; recordLogin?: boolean }
): Promise<void> {
  if (!isFirebaseAccountEligibleForFirestore(fbUser) || !BLUEPRINT_LIMITS.idPattern.test(fbUser.uid)) {
    return
  }

  const uid = fbUser.uid
  const userPath = `users/${uid}`
  const userRef = doc(db, 'users', uid)
  const localPrivate = readLocalPrivateState(uid)

  const localCachedProfile = (() => {
    try {
      const raw = localStorage.getItem(`travelmate_profile_v1_${uid}`)
      const parsed = raw ? JSON.parse(raw) : null
      return parsed && typeof parsed === 'object' ? parsed : null
    } catch {
      return null
    }
  })()

  const cachedFullName = String(localCachedProfile?.full_name || '').trim()
  const cachedUsername = String(localCachedProfile?.username || '').trim()
  const cachedBio = typeof localCachedProfile?.bio === 'string' ? localCachedProfile.bio.slice(0, BLUEPRINT_LIMITS.bioMax) : ''
  const cachedLocation =
    typeof localCachedProfile?.location === 'string'
      ? localCachedProfile.location.slice(0, BLUEPRINT_LIMITS.locationMax)
      : ''
  const cachedInterests = Array.isArray(localCachedProfile?.interests)
    ? localCachedProfile.interests
        .map((x: unknown) => String(x || '').trim().slice(0, BLUEPRINT_LIMITS.interestItemMax))
        .filter(Boolean)
        .slice(0, BLUEPRINT_LIMITS.interestsMax)
    : ['Mountains', 'Temples', 'Food']

  const display = (
    cachedFullName ||
    (fbUser.displayName || '').trim() ||
    (fbUser.email ? fbUser.email.split('@')[0] : '') ||
    (fbUser.phoneNumber || '') ||
    'Traveler'
  ).slice(0, BLUEPRINT_LIMITS.fullNameMax)
  const preferredUsername = options?.initialUsername || localPrivate.username || cachedUsername
  const username =
    preferredUsername && BLUEPRINT_LIMITS.usernamePattern.test(preferredUsername)
      ? preferredUsername.slice(0, BLUEPRINT_LIMITS.usernameMax)
      : sanitizeUsername(display, uid)
  const photo = safePublicAvatar(
    String(localCachedProfile?.avatar_url || '') || fbUser.photoURL || ''
  )

  let profileSnap: DocumentSnapshot | null = null
  try {
    profileSnap = await getDocPreferServer(userRef)
  } catch (error) {
    if (isOfflineError(error)) {
      return
    }
    handleFirestoreError(error, OperationType.GET, userPath)
  }

  if (!profileSnap) {
    return
  }

  let effectiveFullName = display || 'Traveler'
  let effectiveUsername = username
  let effectiveAvatar = photo
  let effectiveCover = safePublicAvatar(String(localCachedProfile?.cover_url || ''))
  let effectiveLocation = cachedLocation

  if (!profileSnap.exists()) {
    try {
      await setDoc(userRef, {
        uid,
        fullName: effectiveFullName,
        username: effectiveUsername,
        bio: cachedBio,
        location: effectiveLocation,
        avatarUrl: effectiveAvatar,
        coverUrl: effectiveCover,
        interests: cachedInterests.length > 0 ? cachedInterests : ['Mountains', 'Temples', 'Food'],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    } catch (error) {
      if (isOfflineError(error)) {
        return
      }
      let existsAfterFailure = false
      try {
        const recheck = await getDoc(userRef)
        existsAfterFailure = recheck.exists()
      } catch {
        existsAfterFailure = false
      }
      if (!existsAfterFailure) {
        handleFirestoreError(error, OperationType.CREATE, userPath)
      }
    }
  } else {
    const pData = profileSnap.data()
    effectiveFullName =
      String(pData?.fullName || effectiveFullName).trim().slice(0, BLUEPRINT_LIMITS.fullNameMax) ||
      'Traveler'
    effectiveUsername = sanitizeUsername(String(pData?.username || effectiveUsername), uid)
    effectiveAvatar = safePublicAvatar(typeof pData?.avatarUrl === 'string' ? pData.avatarUrl : '')
    effectiveCover = safePublicAvatar(typeof pData?.coverUrl === 'string' ? pData.coverUrl : '')
    effectiveLocation = String(pData?.location || '').trim().slice(0, BLUEPRINT_LIMITS.locationMax)
  }

  const privatePath = `users/${uid}/private/info`
  const privateRef = doc(db, 'users', uid, 'private', 'info')
  const email = (fbUser.email || '').trim().slice(0, BLUEPRINT_LIMITS.emailMax)
  const phoneNumber = (fbUser.phoneNumber || localPrivate.phoneNumber || '').trim().slice(0, 32)
  const isPhone = fbUser.providerData?.some((p) => p.providerId === 'phone') || (!email && Boolean(phoneNumber))
  const providerId = (fbUser.providerData?.[0]?.providerId || (isPhone ? 'phone' : 'google.com')).slice(0, 64)
  const hasPassProvider = fbUser.providerData?.some((p) => p.providerId === 'password')

  if (email.length >= 3 || isPhone) {
    let privateSnap: DocumentSnapshot | null = null
    try {
      privateSnap = await getDocPreferServer(privateRef)
    } catch (error) {
      if (isOfflineError(error)) {
        return
      }
      handleFirestoreError(error, OperationType.GET, privatePath)
    }

    if (!privateSnap) {
      return
    }

    const { claim: tokenClaim, effective: tokenEmailVerified } =
      await resolveTokenEmailVerified(fbUser)

    if (!privateSnap.exists()) {
      const initialCompleted = Boolean(
        localPrivate.initialDetailsCompleted || hasPassProvider || isPhone
      )
      const credCompleted = Boolean(localPrivate.credentialSetupCompleted || hasPassProvider)
      const promptDismissed = Boolean(localPrivate.credentialPromptDismissed)
      const safeUsername = isValidRuleUsername(effectiveUsername) ? effectiveUsername.trim() : ''
      try {
        await setDoc(privateRef, {
          uid,
          email,
          emailVerified: isPhone ? Boolean(fbUser.emailVerified) : tokenEmailVerified,
          providerId,
          ...(phoneNumber ? { phoneNumber } : {}),
          ...(safeUsername ? { username: safeUsername } : {}),
          credentialSetupCompleted: credCompleted,
          credentialPromptDismissed: promptDismissed,
          initialDetailsCompleted: initialCompleted,
          ...(localPrivate.permissionLocation
            ? { permissionLocation: localPrivate.permissionLocation }
            : {}),
          ...(localPrivate.permissionMedia ? { permissionMedia: localPrivate.permissionMedia } : {}),
          ...(localPrivate.permissionContacts
            ? { permissionContacts: localPrivate.permissionContacts }
            : {}),
          lastLoginAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
        writeLocalPrivateState(uid, {
          username: effectiveUsername,
          phoneNumber: phoneNumber || undefined,
          credentialSetupCompleted: credCompleted,
          credentialPromptDismissed: promptDismissed,
          initialDetailsCompleted: initialCompleted,
        })
      } catch (error) {
        if (isOfflineError(error)) {
          return
        }
        let existsAfterFailure = false
        try {
          const recheck = await getDoc(privateRef)
          existsAfterFailure = recheck.exists()
        } catch {
          existsAfterFailure = false
        }
        if (!existsAfterFailure) {
          handleFirestoreError(error, OperationType.CREATE, privatePath)
        }
      }
    } else {
      const existingData = privateSnap.data()
      // Cache server private flags locally so returning sessions never re-prompt
      writeLocalPrivateState(uid, {
        username:
          typeof existingData?.username === 'string'
            ? existingData.username
            : effectiveUsername,
        phoneNumber:
          typeof existingData?.phoneNumber === 'string'
            ? existingData.phoneNumber
            : phoneNumber || undefined,
        credentialSetupCompleted:
          typeof existingData?.credentialSetupCompleted === 'boolean'
            ? existingData.credentialSetupCompleted
            : undefined,
        credentialPromptDismissed:
          typeof existingData?.credentialPromptDismissed === 'boolean'
            ? existingData.credentialPromptDismissed
            : undefined,
        initialDetailsCompleted:
          typeof existingData?.initialDetailsCompleted === 'boolean'
            ? existingData.initialDetailsCompleted
            : undefined,
        permissionLocation: sanitizePermissionEnum(existingData?.permissionLocation),
        permissionMedia: sanitizePermissionEnum(existingData?.permissionMedia),
        permissionContacts: sanitizePermissionEnum(existingData?.permissionContacts),
      })

      const safeLocalUsername = isValidRuleUsername(localPrivate.username)
        ? localPrivate.username.trim().slice(0, BLUEPRINT_LIMITS.usernameMax)
        : isValidRuleUsername(effectiveUsername)
          ? effectiveUsername.trim().slice(0, BLUEPRINT_LIMITS.usernameMax)
          : undefined
      const existingUsernameValid =
        existingData?.username === undefined || isValidRuleUsername(existingData?.username)
      const nextEmailVerified = isPhone ? Boolean(fbUser.emailVerified) : tokenEmailVerified

      const needsUpdate =
        existingData?.email !== email ||
        (tokenClaim !== null && existingData?.emailVerified !== nextEmailVerified) ||
        (isPhone && existingData?.emailVerified !== nextEmailVerified) ||
        existingData?.providerId !== providerId ||
        Boolean(phoneNumber && existingData?.phoneNumber !== phoneNumber) ||
        Boolean(options?.recordLogin) ||
        !existingUsernameValid ||
        (localPrivate.credentialSetupCompleted && !existingData?.credentialSetupCompleted) ||
        (localPrivate.credentialPromptDismissed && !existingData?.credentialPromptDismissed) ||
        (localPrivate.initialDetailsCompleted && !existingData?.initialDetailsCompleted)

      if (needsUpdate) {
        const buildPatchPayload = (ev: boolean, hasEmailClaim: boolean): Record<string, any> => {
          const patchPayload: Record<string, any> = {
            email,
            providerId,
            updatedAt: serverTimestamp(),
          }
          if (isPhone || hasEmailClaim) {
            patchPayload.emailVerified = ev
          }
          if (phoneNumber && existingData?.phoneNumber !== phoneNumber) {
            patchPayload.phoneNumber = phoneNumber
          }
          if (safeLocalUsername && (!existingUsernameValid || existingData?.username !== safeLocalUsername)) {
            patchPayload.username = safeLocalUsername
          }
          if (localPrivate.credentialSetupCompleted && !existingData?.credentialSetupCompleted) {
            patchPayload.credentialSetupCompleted = true
          }
          if (localPrivate.credentialPromptDismissed && !existingData?.credentialPromptDismissed) {
            patchPayload.credentialPromptDismissed = true
          }
          if (localPrivate.initialDetailsCompleted && !existingData?.initialDetailsCompleted) {
            patchPayload.initialDetailsCompleted = true
          }
          if (localPrivate.permissionLocation && existingData?.permissionLocation !== localPrivate.permissionLocation) {
            patchPayload.permissionLocation = localPrivate.permissionLocation
          }
          if (localPrivate.permissionMedia && existingData?.permissionMedia !== localPrivate.permissionMedia) {
            patchPayload.permissionMedia = localPrivate.permissionMedia
          }
          if (localPrivate.permissionContacts && existingData?.permissionContacts !== localPrivate.permissionContacts) {
            patchPayload.permissionContacts = localPrivate.permissionContacts
          }
          if (options?.recordLogin) {
            patchPayload.lastLoginAt = serverTimestamp()
          }
          return patchPayload
        }

        try {
          await updateDoc(privateRef, buildPatchPayload(nextEmailVerified, tokenClaim !== null))
        } catch (error) {
          if (isOfflineError(error)) {
            return
          }
          const errCode = String((error as any)?.code || '').toLowerCase()
          if (errCode === 'permission-denied') {
            try {
              const refreshed = await resolveTokenEmailVerified(fbUser, true)
              if (isPhone || refreshed.claim !== null) {
                const retryPayload = buildPatchPayload(
                  isPhone ? Boolean(fbUser.emailVerified) : refreshed.effective,
                  refreshed.claim !== null
                )
                await updateDoc(privateRef, retryPayload)
              }
            } catch {
              // Non-fatal: keep existing session working cleanly instead of blocking profile loads
            }
            return
          }
          handleFirestoreError(error, OperationType.UPDATE, privatePath)
        }
      }
    }
  }

  // Sync PII-free public travelerDirectory entry for buddy discovery
  const dirPath = `travelerDirectory/${uid}`
  const dirRef = doc(db, 'travelerDirectory', uid)
  const usernameLower = effectiveUsername.toLowerCase()
  const fullNameLower = effectiveFullName.toLowerCase()
  try {
    const dirSnap = await getDocPreferServer(dirRef)
    if (dirSnap && !dirSnap.exists()) {
      await setDoc(dirRef, {
        uid,
        fullName: effectiveFullName,
        username: effectiveUsername,
        usernameLower,
        fullNameLower,
        avatarUrl: effectiveAvatar,
        coverUrl: effectiveCover,
        location: effectiveLocation,
        isDiscoverable: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    } else if (dirSnap && dirSnap.exists()) {
      const d = dirSnap.data()
      const needsDirUpdate =
        d?.fullName !== effectiveFullName ||
        d?.username !== effectiveUsername ||
        d?.usernameLower !== usernameLower ||
        d?.fullNameLower !== fullNameLower ||
        (d?.avatarUrl || '') !== effectiveAvatar ||
        (d?.coverUrl || '') !== effectiveCover ||
        (d?.location || '') !== effectiveLocation ||
        d?.isDiscoverable !== true
      if (needsDirUpdate) {
        await updateDoc(dirRef, {
          fullName: effectiveFullName,
          username: effectiveUsername,
          usernameLower,
          fullNameLower,
          avatarUrl: effectiveAvatar,
          coverUrl: effectiveCover,
          location: effectiveLocation,
          isDiscoverable: true,
          updatedAt: serverTimestamp(),
        })
      }
    }
  } catch (error) {
    if (!isOfflineError(error)) {
      handleFirestoreError(error, OperationType.WRITE, dirPath)
    }
  }

  // Sync privacy-preserving SHA-256 emailHash lookup for exact-email buddy invite
  if (email.length >= 3 && typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const emailHash = await hashEmailSha256(email)
      if (/^[a-f0-9]{64}$/.test(emailHash)) {
        const lookupRef = doc(db, 'emailLookup', emailHash)
        const lookupSnap = await getDocPreferServer(lookupRef)
        if (lookupSnap && !lookupSnap.exists()) {
          await setDoc(lookupRef, {
            emailHash,
            uid,
            fullName: effectiveFullName,
            username: effectiveUsername,
            avatarUrl: effectiveAvatar,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        } else if (lookupSnap && lookupSnap.exists()) {
          const l = lookupSnap.data()
          if (
            l?.uid === uid &&
            (l?.fullName !== effectiveFullName ||
              l?.username !== effectiveUsername ||
              (l?.avatarUrl || '') !== effectiveAvatar)
          ) {
            await updateDoc(lookupRef, {
              fullName: effectiveFullName,
              username: effectiveUsername,
              avatarUrl: effectiveAvatar,
              updatedAt: serverTimestamp(),
            })
          }
        }
      }
    } catch (error) {
      if (!isOfflineError(error)) {
        const msg = error instanceof Error ? error.message : String(error)
        if (!msg.toLowerCase().includes('permission')) {
          handleFirestoreError(error, OperationType.WRITE, 'emailLookup')
        }
      }
    }
  }

  syncedUserIds.add(uid)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('travelmate_profile_updated'))
  }
}

export function ensureUserFirestoreDocs(
  fbUser: User,
  options?: { initialUsername?: string; recordLogin?: boolean }
): Promise<void> {
  const uid = fbUser.uid
  const forceFresh = Boolean(options?.recordLogin || options?.initialUsername)
  if (syncedUserIds.has(uid) && !forceFresh) {
    return Promise.resolve()
  }

  const existingPromise = inFlightUserSync.get(uid)
  if (existingPromise) {
    if (!options?.initialUsername) {
      return existingPromise
    }
    const followUp = existingPromise
      .catch(() => {})
      .then(() => runUserFirestoreSync(fbUser, options))
      .finally(() => {
        if (inFlightUserSync.get(uid) === followUp) {
          inFlightUserSync.delete(uid)
        }
      })
    inFlightUserSync.set(uid, followUp)
    return followUp
  }

  const promise = runUserFirestoreSync(fbUser, options).finally(() => {
    if (inFlightUserSync.get(uid) === promise) {
      inFlightUserSync.delete(uid)
    }
  })
  inFlightUserSync.set(uid, promise)
  return promise
}

export async function waitForUserSync(uid: string): Promise<void> {
  const pending = inFlightUserSync.get(uid)
  if (pending) {
    try {
      await pending
    } catch {
      // Do not propagate private/info sync failures into unrelated profile/feed reads
    }
  }
}

export function clearUserSyncCache(uid?: string): void {
  if (uid) {
    syncedUserIds.delete(uid)
  } else {
    syncedUserIds.clear()
  }
}
