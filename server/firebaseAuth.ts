import crypto from 'crypto'
import type express from 'express'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT_DIR = path.resolve(__dirname, '..')
const FIREBASE_CONFIG_FILE = path.join(ROOT_DIR, 'firebase-applet-config.json')

const SAFE_UID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
const MAX_TOKEN_LENGTH = 8192
const CLOCK_SKEW_SEC = 10
const LIVE_TICKET_TTL_MS = 30_000
const MAX_LIVE_TICKETS = 2_000

export interface FirebaseAppletConfig {
  projectId: string
  firestoreDatabaseId: string
  apiKey: string
}

let cachedConfig: FirebaseAppletConfig | null = null

export function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig
  try {
    const raw = fs.readFileSync(FIREBASE_CONFIG_FILE, 'utf8')
    const parsed = JSON.parse(raw)
    cachedConfig = {
      projectId: String(parsed?.projectId || process.env.FIREBASE_PROJECT_ID || '').trim(),
      firestoreDatabaseId: String(
        parsed?.firestoreDatabaseId || process.env.FIRESTORE_DATABASE_ID || '(default)'
      ).trim(),
      apiKey: String(parsed?.apiKey || '').trim(),
    }
  } catch {
    cachedConfig = {
      projectId: String(process.env.FIREBASE_PROJECT_ID || '').trim(),
      firestoreDatabaseId: String(process.env.FIRESTORE_DATABASE_ID || '(default)').trim(),
      apiKey: '',
    }
  }
  return cachedConfig
}

export interface VerifiedAuthUser {
  uid: string
  email: string
  emailVerified: boolean
  phoneNumber: string
  signInProvider: string
  isAnonymous: boolean
  isVerifiedAccount: boolean
  expiresAtSec: number
  issuedAtSec: number
  idToken: string
}

export class AuthVerificationError extends Error {
  readonly code: 'TOKEN_MISSING' | 'TOKEN_MALFORMED' | 'TOKEN_EXPIRED' | 'TOKEN_INVALID' | 'ACCOUNT_UNVERIFIED'
  readonly status: number

  constructor(
    code: AuthVerificationError['code'],
    message: string,
    status: number = 401
  ) {
    super(message)
    this.name = 'AuthVerificationError'
    this.code = code
    this.status = status
  }
}

export type TokenVerifierFn = (idToken: string) => Promise<VerifiedAuthUser>

let testTokenVerifier: TokenVerifierFn | null = null

/**
 * Allows automated tests to substitute a deterministic offline verifier.
 * Never used in production paths.
 */
export function setTestTokenVerifier(verifier: TokenVerifierFn | null): void {
  testTokenVerifier = verifier
}

interface CertCache {
  certs: Record<string, string>
  expiresAtMs: number
}

let certCache: CertCache | null = null
let certFetchInFlight: Promise<Record<string, string>> | null = null

function parseMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return 60 * 60_000
  const m = /max-age=(\d+)/i.exec(cacheControl)
  if (!m) return 60 * 60_000
  const sec = Number(m[1])
  if (!Number.isFinite(sec) || sec <= 0) return 5 * 60_000
  return Math.min(24 * 60 * 60_000, Math.max(60_000, sec * 1000))
}

async function getGoogleSecureTokenCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now()
  if (!forceRefresh && certCache && certCache.expiresAtMs > now) {
    return certCache.certs
  }
  if (!forceRefresh && certFetchInFlight) {
    return certFetchInFlight
  }

  certFetchInFlight = (async () => {
    const res = await fetch(GOOGLE_CERTS_URL, {
      signal: AbortSignal.timeout(6000),
    })
    if (!res.ok) {
      throw new Error(`Unable to fetch public signing certificates (HTTP ${res.status})`)
    }
    const json = (await res.json()) as Record<string, string>
    if (!json || typeof json !== 'object' || Object.keys(json).length === 0) {
      throw new Error('Empty signing certificate map')
    }
    certCache = {
      certs: json,
      expiresAtMs: Date.now() + parseMaxAgeMs(res.headers.get('cache-control')),
    }
    return json
  })()

  try {
    return await certFetchInFlight
  } finally {
    certFetchInFlight = null
  }
}

function decodeBase64UrlJson(segment: string): Record<string, any> | null {
  try {
    if (!segment || !/^[A-Za-z0-9_-]+$/.test(segment)) return null
    const raw = Buffer.from(segment, 'base64url').toString('utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

/**
 * Verifies a Firebase ID token cryptographically using Google's RS256 public X.509 certificates.
 * Works on any Firebase project (zero IAM permissions required).
 * NOTE: Does NOT check server-side token revocation; revocation checks require a billed
 * user-owned project with firebase-admin and roles/firebaseauth.viewer.
 */
export async function verifyFirebaseIdToken(
  rawToken: string,
  options?: { projectId?: string; certsOverride?: Record<string, string> }
): Promise<VerifiedAuthUser> {
  if (typeof rawToken !== 'string') {
    throw new AuthVerificationError('TOKEN_MALFORMED', 'Invalid authentication token.', 401)
  }
  const token = rawToken.trim()
  if (!token) {
    throw new AuthVerificationError('TOKEN_MISSING', 'Authentication token is required.', 401)
  }
  if (token.length > MAX_TOKEN_LENGTH) {
    throw new AuthVerificationError('TOKEN_MALFORMED', 'Invalid authentication token.', 401)
  }

  if (testTokenVerifier && !options?.certsOverride) {
    return testTokenVerifier(token)
  }

  const parts = token.split('.')
  if (parts.length !== 3) {
    throw new AuthVerificationError('TOKEN_MALFORMED', 'Malformed authentication token.', 401)
  }
  const [headerB64, payloadB64, signatureB64] = parts

  const header = decodeBase64UrlJson(headerB64)
  const payload = decodeBase64UrlJson(payloadB64)
  if (!header || !payload) {
    throw new AuthVerificationError('TOKEN_MALFORMED', 'Malformed authentication token.', 401)
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new AuthVerificationError('TOKEN_INVALID', 'Unsupported authentication token signature.', 401)
  }

  const projectId = (options?.projectId || loadFirebaseAppletConfig().projectId).trim()
  if (!projectId) {
    throw new AuthVerificationError('TOKEN_INVALID', 'Authentication project is not configured.', 503)
  }

  let certPem: string | undefined
  try {
    const certs = options?.certsOverride || (await getGoogleSecureTokenCerts(false))
    certPem = certs[header.kid]
    if (!certPem && !options?.certsOverride) {
      const refreshed = await getGoogleSecureTokenCerts(true)
      certPem = refreshed[header.kid]
    }
  } catch {
    throw new AuthVerificationError('TOKEN_INVALID', 'Unable to verify authentication token right now.', 503)
  }

  if (!certPem) {
    throw new AuthVerificationError('TOKEN_INVALID', 'Invalid authentication token.', 401)
  }

  let signatureValid = false
  try {
    const verifier = crypto.createVerify('RSA-SHA256')
    verifier.update(`${headerB64}.${payloadB64}`)
    verifier.end()
    const signatureBuf = Buffer.from(signatureB64, 'base64url')
    signatureValid = verifier.verify(certPem, signatureBuf)
  } catch {
    signatureValid = false
  }

  if (!signatureValid) {
    throw new AuthVerificationError('TOKEN_INVALID', 'Invalid authentication token signature.', 401)
  }

  const nowSec = Math.floor(Date.now() / 1000)
  const exp = Number(payload.exp)
  const iat = Number(payload.iat)
  const authTime = payload.auth_time !== undefined ? Number(payload.auth_time) : iat
  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : ''
  const expectedIss = `https://securetoken.google.com/${projectId}`

  if (!Number.isFinite(exp) || exp <= nowSec - CLOCK_SKEW_SEC) {
    throw new AuthVerificationError('TOKEN_EXPIRED', 'Authentication token has expired.', 401)
  }
  if (!Number.isFinite(iat) || iat > nowSec + CLOCK_SKEW_SEC) {
    throw new AuthVerificationError('TOKEN_INVALID', 'Invalid authentication token timestamp.', 401)
  }
  if (payload.nbf !== undefined) {
    const nbf = Number(payload.nbf)
    if (!Number.isFinite(nbf) || nbf > nowSec + CLOCK_SKEW_SEC) {
      throw new AuthVerificationError('TOKEN_INVALID', 'Authentication token is not yet valid.', 401)
    }
  }
  if (!Number.isFinite(authTime) || authTime > nowSec + CLOCK_SKEW_SEC) {
    throw new AuthVerificationError('TOKEN_INVALID', 'Invalid authentication token auth time.', 401)
  }
  if (payload.aud !== projectId || payload.iss !== expectedIss) {
    throw new AuthVerificationError('TOKEN_INVALID', 'Authentication token audience mismatch.', 401)
  }
  if (!sub || !SAFE_UID_PATTERN.test(sub)) {
    throw new AuthVerificationError('TOKEN_INVALID', 'Invalid authentication subject.', 401)
  }

  const signInProvider = String(payload?.firebase?.sign_in_provider || '').trim()
  const email = typeof payload.email === 'string' ? payload.email.trim() : ''
  const emailVerified = payload.email_verified === true
  const phoneNumber = typeof payload.phone_number === 'string' ? payload.phone_number.trim() : ''
  const isAnonymous = signInProvider === 'anonymous'
  const isVerifiedAccount =
    !isAnonymous && (emailVerified || Boolean(phoneNumber) || signInProvider === 'google.com')

  return {
    uid: sub,
    email,
    emailVerified,
    phoneNumber,
    signInProvider,
    isAnonymous,
    isVerifiedAccount,
    expiresAtSec: exp,
    issuedAtSec: iat,
    idToken: token,
  }
}

export function extractBearerToken(req: express.Request): {
  present: boolean
  token: string
  malformed: boolean
} {
  const raw = req.headers?.authorization
  if (raw === undefined || raw === null) {
    return { present: false, token: '', malformed: false }
  }
  const header = String(raw).trim()
  if (!header) {
    return { present: false, token: '', malformed: false }
  }
  const parts = header.split(/\s+/)
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
    return { present: true, token: '', malformed: true }
  }
  return { present: true, token: parts[1].trim(), malformed: false }
}

declare global {
  namespace Express {
    interface Request {
      authUser?: VerifiedAuthUser
    }
  }
}

/**
 * Attaches req.authUser when a valid Bearer token is provided.
 * If a Bearer header IS supplied and is malformed/invalid/expired, responds immediately with 401
 * instead of silently downgrading the caller to guest.
 * If no Authorization header is present, allows the route handler to enforce guest policy/quotas.
 */
export function optionalFirebaseAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const extracted = extractBearerToken(req)
  if (!extracted.present) {
    next()
    return
  }
  if (extracted.malformed) {
    res.status(401).json({
      code: 'TOKEN_MALFORMED',
      error: 'Invalid Authorization header format.',
    })
    return
  }

  void verifyFirebaseIdToken(extracted.token)
    .then((user) => {
      req.authUser = user
      next()
    })
    .catch((err) => {
      const status = err instanceof AuthVerificationError ? err.status : 401
      const code = err instanceof AuthVerificationError ? err.code : 'TOKEN_INVALID'
      const message =
        err instanceof AuthVerificationError ? err.message : 'Authentication token is invalid.'
      res.status(status).json({ code, error: message })
    })
}

export function createRequiredFirebaseAuth(options?: { requireVerified?: boolean }) {
  const requireVerified = options?.requireVerified !== false
  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const extracted = extractBearerToken(req)
    if (!extracted.present) {
      res.status(401).json({
        code: 'TOKEN_MISSING',
        error: 'Authentication is required for this endpoint.',
      })
      return
    }
    if (extracted.malformed) {
      res.status(401).json({
        code: 'TOKEN_MALFORMED',
        error: 'Invalid Authorization header format.',
      })
      return
    }

    void verifyFirebaseIdToken(extracted.token)
      .then((user) => {
        if (requireVerified && !user.isVerifiedAccount) {
          res.status(403).json({
            code: 'ACCOUNT_UNVERIFIED',
            error: 'A verified account is required for this action.',
          })
          return
        }
        req.authUser = user
        next()
      })
      .catch((err) => {
        const status = err instanceof AuthVerificationError ? err.status : 401
        const code = err instanceof AuthVerificationError ? err.code : 'TOKEN_INVALID'
        const message =
          err instanceof AuthVerificationError ? err.message : 'Authentication token is invalid.'
        res.status(status).json({ code, error: message })
      })
  }
}

export const requireVerifiedFirebaseAuth = createRequiredFirebaseAuth({ requireVerified: true })

// --- Short-lived single-use Live WebSocket authentication tickets ---

interface LiveTicketEntry {
  uid: string
  expiresAtMs: number
  user: Omit<VerifiedAuthUser, 'idToken'>
}

const liveTickets = new Map<string, LiveTicketEntry>()

function pruneLiveTickets(now: number): void {
  for (const [key, entry] of liveTickets.entries()) {
    if (entry.expiresAtMs <= now) liveTickets.delete(key)
  }
  while (liveTickets.size >= MAX_LIVE_TICKETS) {
    const oldest = liveTickets.keys().next().value
    if (!oldest) break
    liveTickets.delete(oldest)
  }
}

export function issueLiveTicket(user: VerifiedAuthUser, ttlMs = LIVE_TICKET_TTL_MS): {
  ticket: string
  expiresInMs: number
} {
  const now = Date.now()
  pruneLiveTickets(now)
  const boundedTtl = Math.min(60_000, Math.max(5_000, ttlMs))
  const ticket = crypto.randomBytes(32).toString('base64url')
  const ticketHash = crypto.createHash('sha256').update(ticket).digest('hex')
  const { idToken: _omit, ...safeUser } = user
  liveTickets.set(ticketHash, {
    uid: user.uid,
    expiresAtMs: now + boundedTtl,
    user: safeUser,
  })
  return { ticket, expiresInMs: boundedTtl }
}

export function consumeLiveTicket(rawTicket: string): VerifiedAuthUser | null {
  const clean = String(rawTicket || '').trim()
  if (!clean || clean.length < 16 || clean.length > 128) return null
  const now = Date.now()
  pruneLiveTickets(now)
  const ticketHash = crypto.createHash('sha256').update(clean).digest('hex')
  const entry = liveTickets.get(ticketHash)
  if (!entry) return null
  // Single-use: always delete before checking expiry
  liveTickets.delete(ticketHash)
  if (entry.expiresAtMs <= now) return null
  return {
    ...entry.user,
    idToken: '',
  }
}

export function clearLiveTicketsForTest(): void {
  liveTickets.clear()
}
