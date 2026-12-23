import { getApp, getApps, initializeApp } from 'firebase/app'
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth'
import {
  disableNetwork,
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
  type FirestoreSettings,
} from 'firebase/firestore'
import firebaseConfig from '../../firebase-applet-config.json'

const app = getApps().length ? getApp() : initializeApp(firebaseConfig)

let db: Firestore
try {
  const settings: FirestoreSettings = {
    experimentalAutoDetectLongPolling: true,
  }
  db = initializeFirestore(app, settings, firebaseConfig.firestoreDatabaseId)
} catch {
  db = getFirestore(app, firebaseConfig.firestoreDatabaseId)
}

export { db }
export const auth = getAuth(app)
setPersistence(auth, browserLocalPersistence).catch(() => {})

export const googleProvider = new GoogleAuthProvider()
googleProvider.setCustomParameters({ prompt: 'select_account' })

export const BLUEPRINT_LIMITS = {
  idMax: 128,
  idPattern: /^[a-zA-Z0-9_-]+$/,
  fullNameMax: 80,
  usernameMin: 2,
  usernameMax: 40,
  usernamePattern: /^[a-zA-Z0-9_.-]+$/,
  bioMax: 240,
  locationMax: 80,
  urlMax: 2048,
  avatarDataMax: 120000,
  coverDataMax: 240000,
  interestsMax: 12,
  interestItemMax: 40,
  emailMax: 254,
  tripTitleMax: 120,
  destinationMax: 120,
  countryMax: 80,
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string
  operationType: OperationType
  path: string | null
  authInfo: {
    userId?: string | null
    emailVerified?: boolean | null
    isAnonymous?: boolean | null
    tenantId?: string | null
    providerIds?: (string | null)[]
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerIds:
        auth.currentUser?.providerData?.map(provider => provider.providerId) || [],
    },
    operationType,
    path,
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo))
  throw new Error(JSON.stringify(errInfo))
}

export async function waitForFirestoreSubscriptionReady(
  viewerUid?: string,
  isCancelled?: () => boolean
): Promise<boolean> {
  if (!viewerUid || isCancelled?.()) return false
  if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine === false) {
    await new Promise<void>((resolve) => {
      if (isCancelled?.() || navigator.onLine !== false) {
        resolve()
        return
      }
      const onOnline = () => {
        window.removeEventListener('online', onOnline)
        resolve()
      }
      window.addEventListener('online', onOnline, { once: true })
    })
  }
  if (isCancelled?.()) return false
  try {
    await auth.authStateReady()
  } catch {
    return false
  }
  if (isCancelled?.()) return false
  const fbUser = auth.currentUser
  if (!fbUser || fbUser.uid !== viewerUid || fbUser.isAnonymous) return false
  try {
    let tokenResult = await fbUser.getIdTokenResult()
    const isNonAnon = tokenResult?.signInProvider !== 'anonymous'
    if (!isNonAnon) {
      tokenResult = await fbUser.getIdTokenResult(true)
    }
    return !isCancelled?.() && tokenResult?.signInProvider !== 'anonymous'
  } catch {
    return false
  }
}

export async function fetchAuthoritativeEmailVerified(idToken: string): Promise<boolean | null> {
  if (!idToken) return null
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      }
    )
    if (!res.ok) return null
    const data = await res.json().catch(() => null)
    const userRecord = Array.isArray(data?.users) ? data.users[0] : null
    if (!userRecord || typeof userRecord.emailVerified !== 'boolean') return null
    return userRecord.emailVerified
  } catch {
    return null
  }
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return
  }
  let restReachable = false
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/test/connection?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        signal: AbortSignal.timeout(4000),
      }
    )
    if (res.status === 400 || res.status === 401) {
      console.error('Please check your Firebase configuration.')
      return
    }
    // 200 / 403 (PERMISSION_DENIED) / 404 (doc missing) means config is valid & backend is reachable
    if (res.status === 200 || res.status === 403 || res.status === 404) {
      restReachable = true
    }
  } catch {
    // Device is offline or firestore.googleapis.com is unreachable on this network; skip getDocFromServer to avoid 10s timeout noise
    return
  }

  if (!restReachable) {
    return
  }

  try {
    await getDocFromServer(doc(db, 'test', 'connection'))
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      // Backend already confirmed reachable via REST; WebChannel transport recovered or throttled transiently
      return
    }
  }
}

if (typeof window !== 'undefined') {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    void disableNetwork(db).catch(() => {})
  }
  window.addEventListener('offline', () => {
    void disableNetwork(db).catch(() => {})
  })
  window.addEventListener('online', () => {
    void enableNetwork(db)
      .then(() => testConnection())
      .catch(() => {})
  })
  window.setTimeout(() => {
    void testConnection()
  }, 1200)
}
