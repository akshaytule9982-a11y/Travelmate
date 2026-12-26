import crypto from 'crypto'
import express from 'express'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { AuthVerificationError, verifyFirebaseIdToken } from './firebaseAuth.ts'
import {
  applyRateLimitHeaders,
  consumeRateLimit,
  getClientIp,
  getRateLimitStore,
  RATE_LIMIT_POLICIES,
} from './rateLimit.ts'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT_DIR = path.resolve(__dirname, '..')
const DATA_DIR = path.join(ROOT_DIR, '.data')
const CREDENTIALS_FILE = path.join(DATA_DIR, 'username-credentials.json')

const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]{2,40}$/
const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_KEYLEN = 64
const HASH_VERSION_PREFIX = `scrypt$N=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}$`

export interface CredentialRecord {
  uid: string
  username: string
  usernameLower: string
  email: string
  salt: string
  passwordHash: string
  updatedAt: string
}

export interface CredentialStore {
  readonly kind: 'file' | 'redis-rest' | 'postgres-rest'
  getByUid(uid: string): Promise<CredentialRecord | null>
  getByUsernameLower(usernameLower: string): Promise<CredentialRecord | null>
  save(record: CredentialRecord, previousUsernameLower?: string): Promise<void>
  listAll?(): Promise<CredentialRecord[]>
}

interface VerifiedFirebaseUser {
  uid: string
  email: string
  phoneNumber: string
  emailVerified: boolean
  hasGoogleProvider: boolean
  hasPasswordProvider: boolean
  isPhoneOnly: boolean
}

export function normalizeUsernameInput(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.trim().replace(/^@+/, '')
}

/**
 * Versioned scrypt hash format: scrypt$N=16384,r=8,p=1$<saltHex>$<hashHex>
 * Preserves legacy unversioned (salt + hex) hashes during verification and upgrades them on login.
 */
export function hashPasswordVersioned(password: string, saltHex?: string): {
  salt: string
  passwordHash: string
} {
  const salt = saltHex || crypto.randomBytes(16).toString('hex')
  const derived = crypto
    .scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P })
    .toString('hex')
  return {
    salt,
    passwordHash: `${HASH_VERSION_PREFIX}${salt}$${derived}`,
  }
}

export function needsPasswordRehash(storedHash: string): boolean {
  return !storedHash.startsWith(HASH_VERSION_PREFIX)
}

export function verifyPasswordCompat(
  password: string,
  saltHex: string,
  storedHash: string
): boolean {
  try {
    if (storedHash.startsWith('scrypt$')) {
      const parts = storedHash.split('$')
      if (parts.length !== 4) return false
      const paramStr = parts[1]
      const embeddedSalt = parts[2]
      const expectedHex = parts[3]
      const params: Record<string, number> = {}
      for (const kv of paramStr.split(',')) {
        const [k, v] = kv.split('=')
        const n = Number(v)
        if (!k || !Number.isFinite(n) || n <= 0) return false
        params[k] = n
      }
      const N = params.N || SCRYPT_N
      const r = params.r || SCRYPT_R
      const p = params.p || SCRYPT_P
      const derived = crypto.scryptSync(password, embeddedSalt, SCRYPT_KEYLEN, { N, r, p })
      const expected = Buffer.from(expectedHex, 'hex')
      if (derived.length !== expected.length) return false
      return crypto.timingSafeEqual(derived, expected)
    }

    // Legacy unversioned scryptSync(password, saltHex, 64).toString('hex')
    const derived = crypto.scryptSync(password, saltHex, 64)
    const expected = Buffer.from(storedHash, 'hex')
    if (derived.length !== expected.length) return false
    return crypto.timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}

// --- Storage Adapters ---

function isValidCredentialRecord(item: any): item is CredentialRecord {
  return Boolean(
    item &&
      typeof item.uid === 'string' &&
      typeof item.username === 'string' &&
      typeof item.usernameLower === 'string' &&
      typeof item.email === 'string' &&
      typeof item.salt === 'string' &&
      typeof item.passwordHash === 'string'
  )
}

export class FileCredentialStore implements CredentialStore {
  readonly kind = 'file' as const
  private readonly filePath: string
  private readonly recordsByUid = new Map<string, CredentialRecord>()
  private readonly uidByUsernameLower = new Map<string, string>()

  constructor(filePath = CREDENTIALS_FILE) {
    this.filePath = filePath
    this.load()
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return
      const raw = fs.readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return
      this.recordsByUid.clear()
      this.uidByUsernameLower.clear()
      for (const item of parsed) {
        if (isValidCredentialRecord(item)) {
          this.recordsByUid.set(item.uid, item)
          this.uidByUsernameLower.set(item.usernameLower, item.uid)
        }
      }
    } catch (err) {
      console.warn('Could not load credential store:', err)
    }
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      const tmpFile = `${this.filePath}.${process.pid}.${Date.now()}.tmp`
      const payload = JSON.stringify(Array.from(this.recordsByUid.values()), null, 2)
      fs.writeFileSync(tmpFile, payload, { encoding: 'utf8', mode: 0o600 })
      fs.renameSync(tmpFile, this.filePath)
    } catch (err) {
      console.error('Could not persist credential store:', err)
      throw err
    }
  }

  async getByUid(uid: string): Promise<CredentialRecord | null> {
    return this.recordsByUid.get(uid) || null
  }

  async getByUsernameLower(usernameLower: string): Promise<CredentialRecord | null> {
    const uid = this.uidByUsernameLower.get(usernameLower)
    if (!uid) return null
    return this.recordsByUid.get(uid) || null
  }

  async save(record: CredentialRecord, previousUsernameLower?: string): Promise<void> {
    if (previousUsernameLower && previousUsernameLower !== record.usernameLower) {
      this.uidByUsernameLower.delete(previousUsernameLower)
    }
    this.recordsByUid.set(record.uid, record)
    this.uidByUsernameLower.set(record.usernameLower, record.uid)
    this.persist()
  }

  async listAll(): Promise<CredentialRecord[]> {
    return Array.from(this.recordsByUid.values())
  }
}

/**
 * Durable Redis REST credential store (e.g. Upstash Redis) shared across all server instances.
 * Keys:
 * - tm:cred:uid:<uid> -> JSON CredentialRecord
 * - tm:cred:uname:<usernameLower> -> <uid>
 */
export class RedisRestCredentialStore implements CredentialStore {
  readonly kind = 'redis-rest' as const
  private readonly baseUrl: string
  private readonly token: string

  constructor(baseUrl: string, token: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
    this.token = token
  }

  private async pipeline(commands: Array<Array<string>>): Promise<any[]> {
    const res = await fetch(`${this.baseUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(3000),
    })
    if (!res.ok) throw new Error(`Credential store HTTP ${res.status}`)
    const data = await res.json()
    if (!Array.isArray(data) || data.length !== commands.length) {
      throw new Error('Invalid credential store response')
    }
    for (const item of data) {
      if (!item || typeof item !== 'object' || 'error' in item) {
        throw new Error('Credential store command error')
      }
    }
    return data
  }

  async getByUid(uid: string): Promise<CredentialRecord | null> {
    const out = await this.pipeline([['GET', `tm:cred:uid:${uid}`]])
    const raw = out[0]?.result
    if (!raw || typeof raw !== 'string') return null
    const parsed = JSON.parse(raw)
    return isValidCredentialRecord(parsed) ? parsed : null
  }

  async getByUsernameLower(usernameLower: string): Promise<CredentialRecord | null> {
    const out = await this.pipeline([['GET', `tm:cred:uname:${usernameLower}`]])
    const uid = out[0]?.result
    if (!uid || typeof uid !== 'string') return null
    return this.getByUid(uid)
  }

  async save(record: CredentialRecord, previousUsernameLower?: string): Promise<void> {
    const cmds: Array<Array<string>> = [
      ['SET', `tm:cred:uid:${record.uid}`, JSON.stringify(record)],
      ['SET', `tm:cred:uname:${record.usernameLower}`, record.uid],
    ]
    if (previousUsernameLower && previousUsernameLower !== record.usernameLower) {
      cmds.push(['DEL', `tm:cred:uname:${previousUsernameLower}`])
    }
    await this.pipeline(cmds)
  }
}

/**
 * Durable Postgres/Supabase PostgREST credential store (server-only service key).
 * Requires migration: supabase/migrations/20261221_username_credentials.sql
 */
export class PostgresRestCredentialStore implements CredentialStore {
  readonly kind = 'postgres-rest' as const
  private readonly baseUrl: string
  private readonly serviceKey: string
  private readonly tableName: string

  constructor(baseUrl: string, serviceKey: string, tableName = 'username_credentials') {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
    this.serviceKey = serviceKey
    this.tableName = tableName
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      apikey: this.serviceKey,
      Authorization: `Bearer ${this.serviceKey}`,
      'Content-Type': 'application/json',
      ...extra,
    }
  }

  private mapRow(row: any): CredentialRecord | null {
    if (!row) return null
    const rec: CredentialRecord = {
      uid: String(row.uid || ''),
      username: String(row.username || ''),
      usernameLower: String(row.username_lower || row.usernameLower || ''),
      email: String(row.email || ''),
      salt: String(row.salt || ''),
      passwordHash: String(row.password_hash || row.passwordHash || ''),
      updatedAt: String(row.updated_at || row.updatedAt || new Date().toISOString()),
    }
    return isValidCredentialRecord(rec) ? rec : null
  }

  async getByUid(uid: string): Promise<CredentialRecord | null> {
    const url = `${this.baseUrl}/rest/v1/${this.tableName}?uid=eq.${encodeURIComponent(uid)}&limit=1`
    const res = await fetch(url, { headers: this.headers(), signal: AbortSignal.timeout(3000) })
    if (!res.ok) throw new Error(`Credential store HTTP ${res.status}`)
    const rows = await res.json()
    return Array.isArray(rows) ? this.mapRow(rows[0]) : null
  }

  async getByUsernameLower(usernameLower: string): Promise<CredentialRecord | null> {
    const url = `${this.baseUrl}/rest/v1/${this.tableName}?username_lower=eq.${encodeURIComponent(usernameLower)}&limit=1`
    const res = await fetch(url, { headers: this.headers(), signal: AbortSignal.timeout(3000) })
    if (!res.ok) throw new Error(`Credential store HTTP ${res.status}`)
    const rows = await res.json()
    return Array.isArray(rows) ? this.mapRow(rows[0]) : null
  }

  async save(record: CredentialRecord): Promise<void> {
    const url = `${this.baseUrl}/rest/v1/${this.tableName}?on_conflict=uid`
    const res = await fetch(url, {
      method: 'POST',
      headers: this.headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify({
        uid: record.uid,
        username: record.username,
        username_lower: record.usernameLower,
        email: record.email,
        salt: record.salt,
        password_hash: record.passwordHash,
        updated_at: record.updatedAt,
      }),
      signal: AbortSignal.timeout(3000),
    })
    if (!res.ok) throw new Error(`Credential store HTTP ${res.status}`)
  }
}

/**
 * Non-destructive migration helper: copies legacy .data/username-credentials.json entries
 * into a durable CredentialStore without deleting or invalidating any existing accounts or hashes.
 */
export async function migrateFileCredentialsToStore(
  targetStore: CredentialStore,
  sourceFilePath = CREDENTIALS_FILE
): Promise<{ migrated: number; skippedExisting: number; totalSource: number }> {
  const fileStore = new FileCredentialStore(sourceFilePath)
  const records = await fileStore.listAll()
  let migrated = 0
  let skippedExisting = 0
  for (const record of records) {
    const existing = await targetStore.getByUid(record.uid)
    if (existing) {
      skippedExisting += 1
      continue
    }
    await targetStore.save(record)
    migrated += 1
  }
  return { migrated, skippedExisting, totalSource: records.length }
}

function buildDefaultCredentialStore(): CredentialStore {
  const pgUrl = String(process.env.CREDENTIALS_STORE_URL || process.env.SUPABASE_URL || '').trim()
  const pgKey = String(
    process.env.CREDENTIALS_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  ).trim()
  if (pgUrl && pgKey && pgUrl.startsWith('https://')) {
    return new PostgresRestCredentialStore(pgUrl, pgKey)
  }

  const redisUrl = String(
    process.env.CREDENTIALS_REDIS_URL || process.env.RATE_LIMIT_REDIS_URL || ''
  ).trim()
  const redisToken = String(
    process.env.CREDENTIALS_REDIS_TOKEN || process.env.RATE_LIMIT_REDIS_TOKEN || ''
  ).trim()
  if (redisUrl && redisToken && redisUrl.startsWith('https://')) {
    return new RedisRestCredentialStore(redisUrl, redisToken)
  }

  if (process.env.NODE_ENV === 'production') {
    console.warn(
      '[credentials-auth] Running with ephemeral local file credential store. Configure CREDENTIALS_STORE_URL/CREDENTIALS_SERVICE_KEY or CREDENTIALS_REDIS_URL/CREDENTIALS_REDIS_TOKEN for durable multi-instance production persistence.'
    )
  }
  return new FileCredentialStore(CREDENTIALS_FILE)
}

let defaultStore: CredentialStore = buildDefaultCredentialStore()

export function getActiveCredentialStoreKind(): CredentialStore['kind'] {
  return defaultStore.kind
}

export function setDefaultCredentialStoreForTest(store: CredentialStore | null): void {
  defaultStore = store || buildDefaultCredentialStore()
}

async function verifyBearerFirebaseToken(req: express.Request): Promise<VerifiedFirebaseUser | null> {
  const header = String(req.headers.authorization || '').trim()
  if (!header.startsWith('Bearer ')) return null
  const idToken = header.slice(7).trim()
  if (!idToken) return null

  try {
    const verified = await verifyFirebaseIdToken(idToken)
    if (verified.isAnonymous || (!verified.email && !verified.phoneNumber)) return null
    const hasGoogleProvider = verified.signInProvider === 'google.com'
    const hasPasswordProvider = verified.signInProvider === 'password'
    const isPhoneOnly = !verified.email && Boolean(verified.phoneNumber)
    return {
      uid: verified.uid,
      email: verified.email,
      phoneNumber: verified.phoneNumber,
      emailVerified: verified.emailVerified,
      hasGoogleProvider,
      hasPasswordProvider,
      isPhoneOnly,
    }
  } catch (err) {
    const code = err instanceof AuthVerificationError ? err.code : 'TOKEN_INVALID'
    console.warn('[auth] Bearer token rejected:', code)
    return null
  }
}

export function createCredentialsAuthRouter(options?: { store?: CredentialStore }): express.Router {
  const router = express.Router()
  const getStore = () => options?.store || defaultStore

  // Check whether current signed-in user has registered username+password credentials
  router.get('/credential-status', async (req, res) => {
    const verified = await verifyBearerFirebaseToken(req)
    if (!verified) {
      return res.status(401).json({ code: 'TOKEN_INVALID', error: 'Authentication required.' })
    }
    try {
      const existing = await getStore().getByUid(verified.uid)
      return res.json({
        hasCredentials: Boolean(existing),
        username: existing?.username || null,
      })
    } catch {
      return res.status(503).json({ error: 'Credential service temporarily unavailable.' })
    }
  })

  // Authenticated username availability check
  router.get('/check-username', async (req, res) => {
    const verified = await verifyBearerFirebaseToken(req)
    if (!verified) {
      return res.status(401).json({ code: 'TOKEN_INVALID', error: 'Authentication required.' })
    }
    const clean = normalizeUsernameInput(req.query.username)
    if (!USERNAME_PATTERN.test(clean)) {
      return res.json({ available: false, reason: 'Invalid format' })
    }
    try {
      const owner = await getStore().getByUsernameLower(clean.toLowerCase())
      const available = !owner || owner.uid === verified.uid
      return res.json({ available })
    } catch {
      return res.status(503).json({ error: 'Credential service temporarily unavailable.' })
    }
  })

  // Register or update username + password credentials for the verified Firebase user
  router.post('/register-credentials', async (req, res) => {
    const verified = await verifyBearerFirebaseToken(req)
    if (!verified) {
      return res.status(401).json({
        code: 'TOKEN_INVALID',
        error: 'Your sign-in session refreshed. Please tap Save & Continue again.',
      })
    }
    if (!verified.email) {
      return res.status(400).json({
        error: 'Email-linked account is required to register username and password login.',
      })
    }
    if (!verified.emailVerified && !verified.hasGoogleProvider && !verified.hasPasswordProvider) {
      return res.status(403).json({
        code: 'EMAIL_NOT_VERIFIED',
        error: 'Please verify your email address from your inbox first, then tap Refresh & Save.',
      })
    }

    const cleanUsername = normalizeUsernameInput(req.body?.username)
    const password = req.body?.password

    if (!USERNAME_PATTERN.test(cleanUsername)) {
      return res.status(400).json({
        error: 'Username must be 2–40 characters and contain only letters, numbers, ., _, or -.',
      })
    }
    if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
      return res.status(400).json({
        error: 'Password must be between 6 and 128 characters.',
      })
    }

    try {
      const store = getStore()
      const usernameLower = cleanUsername.toLowerCase()
      const currentOwner = await store.getByUsernameLower(usernameLower)
      if (currentOwner && currentOwner.uid !== verified.uid) {
        return res.status(409).json({
          error: 'That username is already taken. Please choose a different username.',
        })
      }

      const prevRecord = await store.getByUid(verified.uid)
      const { salt, passwordHash } = hashPasswordVersioned(password)

      const nextRecord: CredentialRecord = {
        uid: verified.uid,
        username: cleanUsername,
        usernameLower,
        email: verified.email,
        salt,
        passwordHash,
        updatedAt: new Date().toISOString(),
      }

      await store.save(nextRecord, prevRecord?.usernameLower)

      return res.json({
        ok: true,
        username: nextRecord.username,
      })
    } catch {
      return res.status(503).json({ error: 'Unable to save credentials right now.' })
    }
  })

  // Keep username in sync when user edits profile handle
  router.post('/sync-username', async (req, res) => {
    const verified = await verifyBearerFirebaseToken(req)
    if (!verified) {
      return res.status(401).json({
        code: 'TOKEN_INVALID',
        error: 'Your sign-in session refreshed. Please sign in again.',
      })
    }
    if (!verified.emailVerified && !verified.hasGoogleProvider && !verified.hasPasswordProvider) {
      return res.status(403).json({
        code: 'EMAIL_NOT_VERIFIED',
        error: 'Please verify your email address first.',
      })
    }

    try {
      const store = getStore()
      const existing = await store.getByUid(verified.uid)
      if (!existing) {
        return res.json({ ok: true, synced: false })
      }

      const cleanUsername = normalizeUsernameInput(req.body?.username)
      if (!USERNAME_PATTERN.test(cleanUsername)) {
        return res.status(400).json({ error: 'Invalid username format.' })
      }

      const usernameLower = cleanUsername.toLowerCase()
      const currentOwner = await store.getByUsernameLower(usernameLower)
      if (currentOwner && currentOwner.uid !== verified.uid) {
        return res.status(409).json({ error: 'That username is already taken.' })
      }

      const nextRecord: CredentialRecord = {
        ...existing,
        username: cleanUsername,
        usernameLower,
        email: verified.email,
        updatedAt: new Date().toISOString(),
      }
      await store.save(nextRecord, existing.usernameLower)

      return res.json({ ok: true, synced: true, username: nextRecord.username })
    } catch {
      return res.status(503).json({ error: 'Unable to sync username right now.' })
    }
  })

  // Verify username + password server-side before returning the linked email for Firebase sign-in
  router.post('/login-with-username', async (req, res) => {
    const cleanUsername = normalizeUsernameInput(req.body?.username)
    const password = req.body?.password

    if (
      !USERNAME_PATTERN.test(cleanUsername) ||
      typeof password !== 'string' ||
      !password ||
      password.length > 128
    ) {
      return res.status(400).json({ error: 'Please enter a valid username and password.' })
    }

    const usernameLower = cleanUsername.toLowerCase()
    const clientIp = getClientIp(req)
    const ipPolicy = RATE_LIMIT_POLICIES.authAttemptIp()
    const userPolicy = RATE_LIMIT_POLICIES.authAttemptUser()
    const ipRateKey = `ip:${clientIp}`
    const rateKey = `${clientIp}:${usernameLower}`
    const rlStore = getRateLimitStore()

    if (rlStore.peek) {
      const [ipPeek, userPeek] = await Promise.all([
        rlStore.peek(`${ipPolicy.name}:${ipRateKey}`, ipPolicy.limit, ipPolicy.windowMs),
        rlStore.peek(`${userPolicy.name}:${rateKey}`, userPolicy.limit, userPolicy.windowMs),
      ])
      if (!ipPeek.allowed || !userPeek.allowed) {
        const blocking = ipPeek.serviceUnavailable
          ? ipPeek
          : userPeek.serviceUnavailable
            ? userPeek
            : !ipPeek.allowed
              ? ipPeek
              : userPeek
        applyRateLimitHeaders(res, blocking)
        if (blocking.serviceUnavailable) {
          return res.status(503).json({
            code: 'RATE_LIMIT_UNAVAILABLE',
            error: 'Sign-in protection service is temporarily unavailable. Please retry shortly.',
            retryable: true,
          })
        }
        return res.status(429).json({
          code: 'RATE_LIMITED',
          error: `Too many login attempts. Please wait ${blocking.retryAfterSec}s and try again.`,
        })
      }
    }

    let record: CredentialRecord | null = null
    try {
      record = await getStore().getByUsernameLower(usernameLower)
    } catch {
      return res.status(503).json({ error: 'Sign-in service temporarily unavailable.' })
    }

    if (!record) {
      // Constant-work dummy hash prevents timing side-channel user enumeration.
      hashPasswordVersioned(password, '00112233445566778899aabbccddeeff')
      const [ipFail, userFail] = await Promise.all([
        consumeRateLimit(ipPolicy, ipRateKey),
        consumeRateLimit(userPolicy, rateKey),
      ])
      if (!ipFail.allowed || !userFail.allowed) {
        const blocking = ipFail.serviceUnavailable
          ? ipFail
          : userFail.serviceUnavailable
            ? userFail
            : !ipFail.allowed
              ? ipFail
              : userFail
        applyRateLimitHeaders(res, blocking)
        if (blocking.serviceUnavailable) {
          return res.status(503).json({
            code: 'RATE_LIMIT_UNAVAILABLE',
            error: 'Sign-in protection service is temporarily unavailable. Please retry shortly.',
            retryable: true,
          })
        }
        return res.status(429).json({
          code: 'RATE_LIMITED',
          error: `Too many login attempts. Please wait ${blocking.retryAfterSec}s and try again.`,
        })
      }
      return res.status(401).json({ error: 'Invalid username or password.' })
    }

    const valid = verifyPasswordCompat(password, record.salt, record.passwordHash)
    if (!valid) {
      const [ipFail, userFail] = await Promise.all([
        consumeRateLimit(ipPolicy, ipRateKey),
        consumeRateLimit(userPolicy, rateKey),
      ])
      if (!ipFail.allowed || !userFail.allowed) {
        const blocking = ipFail.serviceUnavailable
          ? ipFail
          : userFail.serviceUnavailable
            ? userFail
            : !ipFail.allowed
              ? ipFail
              : userFail
        applyRateLimitHeaders(res, blocking)
        if (blocking.serviceUnavailable) {
          return res.status(503).json({
            code: 'RATE_LIMIT_UNAVAILABLE',
            error: 'Sign-in protection service is temporarily unavailable. Please retry shortly.',
            retryable: true,
          })
        }
        return res.status(429).json({
          code: 'RATE_LIMITED',
          error: `Too many login attempts. Please wait ${blocking.retryAfterSec}s and try again.`,
        })
      }
      return res.status(401).json({ error: 'Invalid username or password.' })
    }

    // Transparently upgrade legacy unversioned scrypt hashes on successful login
    if (needsPasswordRehash(record.passwordHash)) {
      const upgraded = hashPasswordVersioned(password)
      void getStore()
        .save({
          ...record,
          salt: upgraded.salt,
          passwordHash: upgraded.passwordHash,
          updatedAt: new Date().toISOString(),
        })
        .catch(() => {})
    }

    if (rlStore.delete) {
      await rlStore.delete(`${userPolicy.name}:${rateKey}`, userPolicy.windowMs).catch(() => {})
    }
    return res.json({
      ok: true,
      email: record.email,
      username: record.username,
    })
  })

  return router
}
