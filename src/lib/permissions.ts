import { auth } from './firebase'
import {
  readLocalPrivateState,
  updateUserPrivateInfo,
  writeLocalPrivateState,
  type AppPermissionStatus,
} from './userSync'

export type AppPermissionKind = 'location' | 'media' | 'contacts'
export type { AppPermissionStatus }

export interface PermissionPromptRequest {
  id: number
  kind: AppPermissionKind
  reason?: string
  onAllowSync?: () => void
  resolve: (granted: boolean) => void
}

const PERMISSION_EVENT = 'travelmate_permissions_updated'

const KIND_TO_FIELD: Record<
  AppPermissionKind,
  'permissionLocation' | 'permissionMedia' | 'permissionContacts'
> = {
  location: 'permissionLocation',
  media: 'permissionMedia',
  contacts: 'permissionContacts',
}

let nextRequestId = 1
const promptListeners = new Set<(req: PermissionPromptRequest | null) => void>()
const requestQueue: PermissionPromptRequest[] = []
let activeRequest: PermissionPromptRequest | null = null

function activeUid(): string {
  return auth.currentUser?.uid || 'guest'
}

function notifyPromptListeners() {
  promptListeners.forEach((cb) => cb(activeRequest))
}

function advanceQueue() {
  if (activeRequest) return
  const next = requestQueue.shift() || null
  activeRequest = next
  notifyPromptListeners()
}

export function subscribePermissionPrompt(
  cb: (req: PermissionPromptRequest | null) => void
): () => void {
  promptListeners.add(cb)
  cb(activeRequest)
  return () => {
    promptListeners.delete(cb)
  }
}

export function getPermissionStatus(
  kind: AppPermissionKind,
  uid?: string
): AppPermissionStatus {
  const targetUid = uid || activeUid()
  const state = readLocalPrivateState(targetUid)
  const val = state[KIND_TO_FIELD[kind]]
  if (val === 'granted' || val === 'denied' || val === 'prompt') return val
  return 'prompt'
}

export function isPermissionGranted(kind: AppPermissionKind, uid?: string): boolean {
  return getPermissionStatus(kind, uid) === 'granted'
}

export async function setPermissionStatus(
  kind: AppPermissionKind,
  status: AppPermissionStatus
): Promise<void> {
  const field = KIND_TO_FIELD[kind]
  const uid = activeUid()
  writeLocalPrivateState(uid, { [field]: status })
  if (auth.currentUser) {
    await updateUserPrivateInfo(auth.currentUser, { [field]: status })
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PERMISSION_EVENT, { detail: { kind, status } }))
  }
}

export function resolveActivePermissionPrompt(granted: boolean): void {
  const current = activeRequest
  if (!current) return
  if (granted) {
    try {
      current.onAllowSync?.()
    } catch {}
  }
  activeRequest = null
  notifyPromptListeners()
  void setPermissionStatus(current.kind, granted ? 'granted' : 'denied')
  current.resolve(granted)
  advanceQueue()
}

export function requestAppPermission(
  kind: AppPermissionKind,
  reason?: string,
  options?: { background?: boolean; onAllowSync?: () => void }
): Promise<boolean> {
  const currentStatus = getPermissionStatus(kind)
  if (currentStatus === 'granted') {
    try {
      options?.onAllowSync?.()
    } catch {}
    return Promise.resolve(true)
  }

  if (options?.background && currentStatus === 'denied') {
    return Promise.resolve(false)
  }

  return new Promise<boolean>((resolve) => {
    const req: PermissionPromptRequest = {
      id: nextRequestId++,
      kind,
      reason,
      onAllowSync: options?.onAllowSync,
      resolve,
    }
    requestQueue.push(req)
    advanceQueue()
  })
}

export function runWithMediaPermission(
  onGrantedSync: () => void,
  reason = 'Allow TravelMate to access your device photos, videos, and audio files to upload media.'
): void {
  if (isPermissionGranted('media')) {
    onGrantedSync()
    return
  }
  void requestAppPermission('media', reason, { onAllowSync: onGrantedSync })
}

export interface ImportedDeviceContact {
  name: string
  email?: string
  tel?: string
}

export async function pickDeviceContactsWithPermission(): Promise<{
  supported: boolean
  granted: boolean
  contacts: ImportedDeviceContact[]
}> {
  const granted = await requestAppPermission(
    'contacts',
    'Allow TravelMate to access your contacts to find friends and invite trip buddies.'
  )
  if (!granted) {
    return { supported: true, granted: false, contacts: [] }
  }

  const navAny = typeof navigator !== 'undefined' ? (navigator as any) : null
  if (!navAny?.contacts || typeof navAny.contacts.select !== 'function') {
    return { supported: false, granted: true, contacts: [] }
  }

  try {
    const picked = await navAny.contacts.select(['name', 'email', 'tel'], {
      multiple: true,
    })
    const contacts: ImportedDeviceContact[] = Array.isArray(picked)
      ? picked
          .map((c: any) => ({
            name: Array.isArray(c?.name) ? String(c.name[0] || '') : String(c?.name || ''),
            email: Array.isArray(c?.email) ? String(c.email[0] || '') : undefined,
            tel: Array.isArray(c?.tel) ? String(c.tel[0] || '') : undefined,
          }))
          .filter((c) => Boolean(c.name || c.email || c.tel))
      : []
    return { supported: true, granted: true, contacts }
  } catch {
    return { supported: true, granted: true, contacts: [] }
  }
}
