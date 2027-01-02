import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import express from 'express'
import { doc, setDoc, Timestamp } from 'firebase/firestore'
import {
  AuthVerificationError,
  setTestTokenVerifier,
  type VerifiedAuthUser,
} from '../server/firebaseAuth.ts'
import {
  createReportingRouter,
  FileReportOutboxStore,
  PostgresRestModerationReportStore,
  reconcileReportOutbox,
  type ReportTargetVerifier,
  type TargetVerificationResult,
} from '../server/reporting.ts'
import type { ReportContextType } from '../src/lib/safetyConstants.ts'

/**
 * Isolated Authenticated Reporting E2E Integration Suite (Phase 3.5.15)
 *
 * Exercises the REAL Express /api/reports router against:
 *   1. Firebase Auth Emulator (loopback only) — real synthetic sign-up, verification & lookup
 *   2. Firestore Emulator (loopback only) — real firestore.rules enforcement via caller JWT
 *   3. PostgREST (authenticator login role, loopback only) + ephemeral PostgreSQL 16
 *      with all 6 approved migrations, explicit grants/revokes, RLS enabled with zero policies,
 *      ON CONFLICT (idempotency_key), and trg_moderation_audit_immutable trigger.
 *
 * Zero production files modified; zero production secrets or databases accepted.
 */

const PROJECT_ID = String(process.env.FIREBASE_PROJECT_ID || 'demo-travelmate').trim()
const AUTH_EMULATOR_HOST = String(process.env.FIREBASE_AUTH_EMULATOR_HOST || '').trim()
const FIRESTORE_EMULATOR_HOST = String(process.env.FIRESTORE_EMULATOR_HOST || '').trim()
const POSTGREST_URL = String(process.env.TEST_POSTGREST_URL || '').trim()
const SERVICE_ROLE_JWT = String(process.env.TEST_POSTGREST_SERVICE_JWT || '').trim()
const AUTHENTICATED_JWT = String(process.env.TEST_POSTGREST_AUTHENTICATED_JWT || '').trim()
const ANON_JWT = String(process.env.TEST_POSTGREST_ANON_JWT || '').trim()
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules')
const ADMIN_OPS_TOKEN = `test_ops_${crypto.randomBytes(16).toString('hex')}`

const SAFE_UID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/
const DEMO_PROJECT_PATTERN = /^demo-[a-z0-9-]+$/
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
const CLOCK_SKEW_SEC = 10

const EXPECTED_TABLES = [
  'username_credentials',
  'moderation_reports',
  'moderation_audit_log',
  'moderation_report_outbox',
  'moderation_moderators',
  'moderation_user_actions',
] as const

function assertLoopbackHostPort(label: string, rawHostPort: string): { host: string; port: number } {
  assert.ok(rawHostPort, `${label} must be set for isolated reporting E2E tests.`)
  assert.ok(
    !/^https?:\/\//i.test(rawHostPort),
    `${label} must be in host:port format without a scheme (got "${rawHostPort}").`
  )
  const parsed = new URL(`http://${rawHostPort}`)
  assert.ok(
    LOOPBACK_HOSTS.has(parsed.hostname),
    `${label} must point to a loopback host (got "${parsed.hostname}"). Refusing remote target.`
  )
  const port = Number(parsed.port)
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, `${label} has invalid port.`)
  return { host: parsed.hostname, port }
}

function assertLoopbackHttpUrl(label: string, rawUrl: string): string {
  assert.ok(rawUrl, `${label} must be set for isolated reporting E2E tests.`)
  const parsed = new URL(rawUrl)
  assert.equal(parsed.protocol, 'http:', `${label} must use local http:// inside the isolated runner.`)
  assert.ok(
    LOOPBACK_HOSTS.has(parsed.hostname),
    `${label} must point to a loopback host (got "${parsed.hostname}"). Refusing remote target.`
  )
  assert.ok(
    !parsed.hostname.includes('supabase.co') && !rawUrl.includes('krfutpzlxytzizyhumik'),
    `${label} must never reference a hosted Supabase project.`
  )
  return parsed.origin
}

function assertSafeIsolatedEnvironment(): {
  authBaseUrl: string
  firestoreHost: string
  firestorePort: number
  postgrestOrigin: string
} {
  assert.notEqual(
    process.env.NODE_ENV,
    'production',
    'Refusing to run isolated Auth Emulator verifier with NODE_ENV=production.'
  )
  assert.notEqual(
    String(process.env.REQUIRE_PRODUCTION_READINESS || '').toLowerCase(),
    'true',
    'Refusing to run isolated Auth Emulator verifier with REQUIRE_PRODUCTION_READINESS=true.'
  )
  assert.ok(
    DEMO_PROJECT_PATTERN.test(PROJECT_ID),
    `FIREBASE_PROJECT_ID must match /^demo-[a-z0-9-]+$/ (got "${PROJECT_ID}"). Refusing real project.`
  )

  // Refuse accidental injection of hosted Supabase URLs or real Supabase API keys.
  for (const keyName of ['CREDENTIALS_STORE_URL', 'SUPABASE_URL'] as const) {
    const val = String(process.env[keyName] || '').trim()
    if (val) {
      assertLoopbackHttpUrl(keyName, val)
    }
  }
  for (const keyName of ['CREDENTIALS_SERVICE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY'] as const) {
    const val = String(process.env[keyName] || '').trim()
    assert.ok(
      !val.startsWith('sb_secret_') && !val.startsWith('sb_publishable_'),
      `Refusing real Supabase API key in ${keyName} during isolated E2E tests.`
    )
  }

  const auth = assertLoopbackHostPort('FIREBASE_AUTH_EMULATOR_HOST', AUTH_EMULATOR_HOST)
  const fsHost = assertLoopbackHostPort('FIRESTORE_EMULATOR_HOST', FIRESTORE_EMULATOR_HOST)
  const postgrestOrigin = assertLoopbackHttpUrl('TEST_POSTGREST_URL', POSTGREST_URL)

  assert.ok(SERVICE_ROLE_JWT.length > 20, 'TEST_POSTGREST_SERVICE_JWT must be set.')
  assert.ok(AUTHENTICATED_JWT.length > 20, 'TEST_POSTGREST_AUTHENTICATED_JWT must be set.')
  assert.ok(ANON_JWT.length > 20, 'TEST_POSTGREST_ANON_JWT must be set.')

  return {
    authBaseUrl: `http://${auth.host}:${auth.port}`,
    firestoreHost: fsHost.host,
    firestorePort: fsHost.port,
    postgrestOrigin,
  }
}

function decodeBase64UrlJson(segment: string): Record<string, any> | null {
  try {
    if (!segment || !/^[A-Za-z0-9_-]+$/.test(segment)) return null
    const parsed = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

function mintExpiredEmulatorShapedJwt(uid: string, projectId: string): string {
  const b64u = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
  const nowSec = Math.floor(Date.now() / 1000)
  const header = b64u({ alg: 'none', typ: 'JWT' })
  const payload = b64u({
    iss: `https://securetoken.google.com/${projectId}`,
    aud: projectId,
    sub: uid,
    user_id: uid,
    email: 'expired.synth@example.test',
    email_verified: true,
    iat: nowSec - 7200,
    exp: nowSec - 3600,
    firebase: { sign_in_provider: 'password' },
  })
  return `${header}.${payload}.`
}

/**
 * Strictly guarded test-only verifier for the local Firebase Auth Emulator.
 * Injected solely via setTestTokenVerifier() and always cleared in after().
 * Production RS256 verification in server/firebaseAuth.ts is never modified.
 */
function createGuardedEmulatorTokenVerifier(params: {
  authBaseUrl: string
  projectId: string
  allowedSyntheticUids: Set<string>
}) {
  const { authBaseUrl, projectId, allowedSyntheticUids } = params

  return async (rawToken: string): Promise<VerifiedAuthUser> => {
    if (process.env.NODE_ENV === 'production') {
      throw new AuthVerificationError('TOKEN_INVALID', 'Emulator verifier forbidden in production.', 401)
    }
    const token = String(rawToken || '').trim()
    const parts = token.split('.')
    if (parts.length !== 3) {
      throw new AuthVerificationError('TOKEN_MALFORMED', 'Malformed authentication token.', 401)
    }

    const header = decodeBase64UrlJson(parts[0])
    const claims = decodeBase64UrlJson(parts[1])
    if (!header || !claims) {
      throw new AuthVerificationError('TOKEN_MALFORMED', 'Malformed authentication token.', 401)
    }

    // Enforce temporal and audience claims locally before calling Auth Emulator lookup.
    const nowSec = Math.floor(Date.now() / 1000)
    const exp = Number(claims.exp)
    const iat = Number(claims.iat)
    if (!Number.isFinite(exp) || exp <= nowSec - CLOCK_SKEW_SEC) {
      throw new AuthVerificationError('TOKEN_EXPIRED', 'Authentication token has expired.', 401)
    }
    if (!Number.isFinite(iat) || iat > nowSec + CLOCK_SKEW_SEC) {
      throw new AuthVerificationError('TOKEN_INVALID', 'Invalid authentication token timestamp.', 401)
    }
    if (claims.nbf !== undefined) {
      const nbf = Number(claims.nbf)
      if (!Number.isFinite(nbf) || nbf > nowSec + CLOCK_SKEW_SEC) {
        throw new AuthVerificationError('TOKEN_INVALID', 'Authentication token is not yet valid.', 401)
      }
    }
    if (claims.aud !== projectId) {
      throw new AuthVerificationError('TOKEN_INVALID', 'Authentication token audience mismatch.', 401)
    }

    const claimSub = typeof claims.sub === 'string' ? claims.sub.trim() : ''
    if (!claimSub || !SAFE_UID_PATTERN.test(claimSub) || !allowedSyntheticUids.has(claimSub)) {
      throw new AuthVerificationError('TOKEN_INVALID', 'Unknown or non-synthetic test identity.', 401)
    }

    // Verify token authenticity directly against the loopback Firebase Auth Emulator.
    const res = await fetch(
      `${authBaseUrl}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=fake-api-key`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
        signal: AbortSignal.timeout(4000),
      }
    )
    if (!res.ok) {
      throw new AuthVerificationError('TOKEN_INVALID', 'Invalid authentication token.', 401)
    }

    const json = (await res.json()) as { users?: Array<Record<string, any>> }
    const user = json?.users?.[0]
    const uid = typeof user?.localId === 'string' ? user.localId.trim() : ''
    if (!uid || uid !== claimSub || !allowedSyntheticUids.has(uid)) {
      throw new AuthVerificationError('TOKEN_INVALID', 'Invalid authentication token.', 401)
    }

    const email = String(user.email || claims.email || '')
    const emailVerified = user.emailVerified === true && claims.email_verified === true
    const signInProvider = String(claims?.firebase?.sign_in_provider || 'password')

    return {
      uid,
      email,
      emailVerified,
      phoneNumber: String(user.phoneNumber || ''),
      signInProvider,
      isAnonymous: signInProvider === 'anonymous',
      isVerifiedAccount: signInProvider !== 'anonymous' && emailVerified,
      expiresAtSec: exp,
      issuedAtSec: iat,
      idToken: token,
    }
  }
}

/**
 * Caller-scoped Firestore Emulator verifier mirroring FirestoreRestReportTargetVerifier
 * so firestore.rules are enforced against the caller's real Auth Emulator ID token.
 */
class EmulatorFirestoreReportTargetVerifier implements ReportTargetVerifier {
  private readonly baseUrl: string

  constructor(host: string, port: number, projectId: string) {
    this.baseUrl = `http://${host}:${port}/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`
  }

  private async fetchDoc(
    relativePath: string,
    idToken: string
  ): Promise<{ status: number; fields?: Record<string, any> }> {
    const cleanPath = relativePath
      .split('/')
      .filter(Boolean)
      .map((s) => encodeURIComponent(s))
      .join('/')
    const res = await fetch(`${this.baseUrl}/${cleanPath}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return { status: res.status }
    const json = (await res.json().catch(() => null)) as { fields?: Record<string, any> } | null
    return { status: 200, fields: json?.fields || {} }
  }

  async verifyTarget(params: {
    targetType: ReportContextType
    targetId: string
    targetUid: string
    parentContextId?: string
    reporterUid: string
    idToken: string
  }): Promise<TargetVerificationResult> {
    const { targetType, targetId, targetUid, parentContextId, reporterUid, idToken } = params
    if (targetType === 'user') {
      const docRes = await this.fetchDoc(`travelerDirectory/${targetUid}`, idToken)
      if (docRes.status === 404) return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND' }
      if (docRes.status === 403) return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS' }
      if (docRes.status !== 200) return { exists: false, authorized: false, code: 'VERIFICATION_UNAVAILABLE' }
      return { exists: true, authorized: true }
    }
    if (targetType === 'post' || targetType === 'reel') {
      const docRes = await this.fetchDoc(`sharedFeed/${targetId}`, idToken)
      if (docRes.status === 404) return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND' }
      if (docRes.status === 403) return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS' }
      if (docRes.status !== 200) return { exists: false, authorized: false, code: 'VERIFICATION_UNAVAILABLE' }
      const authorUid = String(docRes.fields?.authorUid?.stringValue || '')
      if (!authorUid || authorUid !== targetUid) {
        return { exists: true, authorized: false, code: 'TARGET_MISMATCH' }
      }
      return { exists: true, authorized: true }
    }
    if (targetType === 'message' && parentContextId) {
      const chatRes = await this.fetchDoc(`chats/${parentContextId}`, idToken)
      if (chatRes.status === 404) return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND' }
      if (chatRes.status === 403) return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS' }
      if (chatRes.status !== 200) return { exists: false, authorized: false, code: 'VERIFICATION_UNAVAILABLE' }
      const participants: string[] = (chatRes.fields?.participantUids?.arrayValue?.values || [])
        .map((v: any) => String(v?.stringValue || ''))
        .filter(Boolean)
      if (!participants.includes(reporterUid)) {
        return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS' }
      }
      const msgRes = await this.fetchDoc(`chats/${parentContextId}/messages/${targetId}`, idToken)
      if (msgRes.status === 404) return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND' }
      if (msgRes.status === 403) return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS' }
      if (msgRes.status !== 200) return { exists: false, authorized: false, code: 'VERIFICATION_UNAVAILABLE' }
      const senderUid = String(msgRes.fields?.senderUid?.stringValue || '')
      if (!senderUid || senderUid !== targetUid) {
        return { exists: true, authorized: false, code: 'TARGET_MISMATCH' }
      }
      return { exists: true, authorized: true }
    }
    return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND' }
  }
}

async function createAuthEmulatorUser(params: {
  authBaseUrl: string
  projectId: string
  email: string
  password: string
  verified: boolean
}): Promise<{ uid: string; idToken: string }> {
  const { authBaseUrl, projectId, email, password, verified } = params
  const signUpRes = await fetch(
    `${authBaseUrl}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  )
  assert.equal(signUpRes.status, 200, `Auth Emulator signUp failed (${signUpRes.status})`)
  const created = (await signUpRes.json()) as { localId: string; idToken: string }

  if (!verified) {
    return { uid: created.localId, idToken: created.idToken }
  }

  const updateRes = await fetch(
    `${authBaseUrl}/identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:update`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner',
      },
      body: JSON.stringify({ localId: created.localId, emailVerified: true }),
    }
  )
  assert.equal(updateRes.status, 200, `Auth Emulator emailVerified update failed (${updateRes.status})`)

  const signInRes = await fetch(
    `${authBaseUrl}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  )
  assert.equal(signInRes.status, 200, `Auth Emulator signIn failed (${signInRes.status})`)
  const signedIn = (await signInRes.json()) as { localId: string; idToken: string }
  return { uid: signedIn.localId, idToken: signedIn.idToken }
}

async function startRestV1Proxy(targetOrigin: string): Promise<{
  proxyBaseUrl: string
  close: () => Promise<void>
}> {
  const server = http.createServer(async (req, res) => {
    try {
      const incomingUrl = req.url || '/'
      const upstreamPath = incomingUrl.startsWith('/rest/v1')
        ? incomingUrl.slice('/rest/v1'.length) || '/'
        : incomingUrl
      const chunks: Buffer[] = []
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      }
      const headers: Record<string, string> = {}
      for (const [k, v] of Object.entries(req.headers)) {
        if (k.toLowerCase() === 'host' || v === undefined) continue
        headers[k] = Array.isArray(v) ? v.join(', ') : v
      }
      const upstream = await fetch(`${targetOrigin}${upstreamPath}`, {
        method: req.method,
        headers,
        body:
          req.method === 'GET' || req.method === 'HEAD' || chunks.length === 0
            ? undefined
            : Buffer.concat(chunks),
        signal: AbortSignal.timeout(5000),
      })
      res.statusCode = upstream.status
      upstream.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'transfer-encoding') return
        res.setHeader(key, value)
      })
      res.end(Buffer.from(await upstream.arrayBuffer()))
    } catch (err: any) {
      res.statusCode = 502
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ error: String(err?.message || 'proxy_error') }))
    }
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as AddressInfo
  return {
    proxyBaseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

async function clearAuthEmulatorUsers(authBaseUrl: string, projectId: string): Promise<void> {
  await fetch(`${authBaseUrl}/emulator/v1/projects/${encodeURIComponent(projectId)}/accounts`, {
    method: 'DELETE',
  }).catch(() => undefined)
}

function pgHeaders(jwt: string, extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: jwt,
    Authorization: `Bearer ${jwt}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...extra,
  }
}

describe('TravelMate Isolated Authenticated Reporting E2E (Phase 3.5.15)', () => {
  let env: ReturnType<typeof assertSafeIsolatedEnvironment>
  let rulesEnv: RulesTestEnvironment
  let proxy: { proxyBaseUrl: string; close: () => Promise<void> }
  let apiServer: http.Server
  let apiBaseUrl: string
  let outageApiServer: http.Server
  let outageApiBaseUrl: string
  let tempDir: string
  let devOutbox: FileReportOutboxStore
  let store: PostgresRestModerationReportStore
  let reporter: { uid: string; idToken: string }
  let outboxReporter: { uid: string; idToken: string }
  let unverifiedUser: { uid: string; idToken: string }
  let target: { uid: string; idToken: string }
  const allowedSyntheticUids = new Set<string>()

  before(async () => {
    env = assertSafeIsolatedEnvironment()
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'travelmate-reporting-e2e-'))
    devOutbox = new FileReportOutboxStore(path.join(tempDir, 'outbox.json'))

    // 1. Initialize Firestore Emulator with real production firestore.rules
    rulesEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: fs.readFileSync(RULES_PATH, 'utf8'),
        host: env.firestoreHost,
        port: env.firestorePort,
      },
    })

    // 2. Start local /rest/v1/* proxy pointing at authenticator-backed PostgREST
    proxy = await startRestV1Proxy(env.postgrestOrigin)
    store = new PostgresRestModerationReportStore(proxy.proxyBaseUrl, SERVICE_ROLE_JWT)

    // 3. Create synthetic Auth Emulator identities first, then lock verifier to their UIDs
    await clearAuthEmulatorUsers(env.authBaseUrl, PROJECT_ID)
    reporter = await createAuthEmulatorUser({
      authBaseUrl: env.authBaseUrl,
      projectId: PROJECT_ID,
      email: 'reporter.synth@example.test',
      password: crypto.randomBytes(12).toString('base64url'),
      verified: true,
    })
    outboxReporter = await createAuthEmulatorUser({
      authBaseUrl: env.authBaseUrl,
      projectId: PROJECT_ID,
      email: 'outbox.reporter.synth@example.test',
      password: crypto.randomBytes(12).toString('base64url'),
      verified: true,
    })
    unverifiedUser = await createAuthEmulatorUser({
      authBaseUrl: env.authBaseUrl,
      projectId: PROJECT_ID,
      email: 'unverified.synth@example.test',
      password: crypto.randomBytes(12).toString('base64url'),
      verified: false,
    })
    target = await createAuthEmulatorUser({
      authBaseUrl: env.authBaseUrl,
      projectId: PROJECT_ID,
      email: 'target.synth@example.test',
      password: crypto.randomBytes(12).toString('base64url'),
      verified: true,
    })
    allowedSyntheticUids.add(reporter.uid)
    allowedSyntheticUids.add(outboxReporter.uid)
    allowedSyntheticUids.add(unverifiedUser.uid)
    allowedSyntheticUids.add(target.uid)

    // 4. Inject strictly guarded test-only Auth Emulator verifier
    setTestTokenVerifier(
      createGuardedEmulatorTokenVerifier({
        authBaseUrl: env.authBaseUrl,
        projectId: PROJECT_ID,
        allowedSyntheticUids,
      })
    )

    const targetVerifier = new EmulatorFirestoreReportTargetVerifier(
      env.firestoreHost,
      env.firestorePort,
      PROJECT_ID
    )

    // 5. Real reporting router in fail-closed durable mode (mirrors production)
    const app = express()
    app.use(express.json())
    app.use(
      '/api',
      createReportingRouter({
        store,
        outbox: new FileReportOutboxStore(path.join(tempDir, 'prod-outbox-unused.json')),
        targetVerifier,
        adminToken: ADMIN_OPS_TOKEN,
        requireDurableStore: true,
      })
    )
    apiServer = http.createServer(app)
    await new Promise<void>((resolve) => apiServer.listen(0, '127.0.0.1', resolve))
    apiBaseUrl = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`

    // 6. Separate router simulating non-prod SQL outage -> temp FileReportOutboxStore recovery
    const outageApp = express()
    outageApp.use(express.json())
    outageApp.use(
      '/api',
      createReportingRouter({
        store: new PostgresRestModerationReportStore('http://127.0.0.1:1', SERVICE_ROLE_JWT),
        outbox: devOutbox,
        targetVerifier,
        adminToken: ADMIN_OPS_TOKEN,
        requireDurableStore: false,
      })
    )
    outageApiServer = http.createServer(outageApp)
    await new Promise<void>((resolve) => outageApiServer.listen(0, '127.0.0.1', resolve))
    outageApiBaseUrl = `http://127.0.0.1:${(outageApiServer.address() as AddressInfo).port}`
  })

  beforeEach(async () => {
    await rulesEnv.clearFirestore()
    const now = Timestamp.fromDate(new Date('2026-12-30T00:00:00Z'))
    await rulesEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      await setDoc(doc(db, 'travelerDirectory', target.uid), {
        uid: target.uid,
        fullName: 'Synthetic Target',
        username: 'synth_target',
        usernameLower: 'synth_target',
        fullNameLower: 'synthetic target',
        isDiscoverable: true,
        createdAt: now,
        updatedAt: now,
      })
      await setDoc(doc(db, 'sharedFeed', 'post_synth_1'), {
        id: 'post_synth_1',
        authorUid: target.uid,
        audience: 'Public',
        allowedFriendUids: [],
        caption: 'Synthetic public post for isolated E2E testing',
        likesCount: 0,
        createdAt: now,
        updatedAt: now,
      })
      await setDoc(doc(db, 'chats', 'chat_private_other'), {
        id: 'chat_private_other',
        participantUids: [target.uid, 'someone_else_uid'],
        createdAt: now,
        updatedAt: now,
      })
      await setDoc(doc(db, 'chats', 'chat_private_other', 'messages', 'msg_1'), {
        senderUid: target.uid,
        text: 'Private synthetic text must never be copied',
        createdAt: now,
      })
    })
  })

  after(async () => {
    try {
      if (apiServer) await new Promise<void>((resolve) => apiServer.close(() => resolve()))
      if (outageApiServer) await new Promise<void>((resolve) => outageApiServer.close(() => resolve()))
      if (proxy) await proxy.close()
      if (env) await clearAuthEmulatorUsers(env.authBaseUrl, PROJECT_ID)
      if (rulesEnv) await rulesEnv.cleanup()
      if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true })
    } finally {
      // Always reset test verifier even if teardown encounters an error.
      setTestTokenVerifier(null)
    }
  })

  it('1. valid authenticated report persists once with single immutable audit row and deduplicates replay', async () => {
    const payload = {
      targetType: 'post',
      targetId: 'post_synth_1',
      targetUid: target.uid,
      reason: 'harassment',
      details: 'Isolated E2E synthetic report.',
    }

    const res1 = await fetch(`${apiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reporter.idToken}`,
      },
      body: JSON.stringify(payload),
    })
    assert.equal(res1.status, 201)
    const body1 = (await res1.json()) as any
    assert.equal(body1.ok, true)
    assert.equal(body1.duplicate, false)
    assert.equal(body1.ingestionStatus, 'ingested')
    assert.ok(body1.reportId)
    assert.ok(body1.caseRef)

    // Duplicate replay with identical reporter/target/type/reason/day
    const res2 = await fetch(`${apiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reporter.idToken}`,
      },
      body: JSON.stringify(payload),
    })
    assert.equal(res2.status, 200)
    const body2 = (await res2.json()) as any
    assert.equal(body2.ok, true)
    assert.equal(body2.duplicate, true)
    assert.equal(body2.reportId, body1.reportId)
    assert.equal(body2.caseRef, body1.caseRef)

    // Verify single row in moderation_reports and single 'ingested' row in moderation_audit_log
    const reportRowsRes = await fetch(
      `${proxy.proxyBaseUrl}/rest/v1/moderation_reports?report_id=eq.${encodeURIComponent(body1.reportId)}`,
      { headers: pgHeaders(SERVICE_ROLE_JWT) }
    )
    assert.equal(reportRowsRes.status, 200)
    const reportRows = (await reportRowsRes.json()) as any[]
    assert.equal(reportRows.length, 1)
    assert.equal(reportRows[0].reporter_uid, reporter.uid)
    assert.equal(reportRows[0].target_uid, target.uid)
    assert.equal(reportRows[0].review_status, 'pending')

    const auditRows = await store.listAuditForReport(body1.reportId)
    assert.equal(auditRows.length, 1)
    assert.equal(auditRows[0].action, 'ingested')
    assert.equal(auditRows[0].actorUid, 'system:api_reports')

    // Verify audit immutability trigger (blocks DELETE and UPDATE even for service_role)
    const delAuditRes = await fetch(
      `${proxy.proxyBaseUrl}/rest/v1/moderation_audit_log?report_id=eq.${encodeURIComponent(body1.reportId)}`,
      { method: 'DELETE', headers: pgHeaders(SERVICE_ROLE_JWT) }
    )
    assert.ok(delAuditRes.status >= 400, `Expected DELETE on audit log to fail, got ${delAuditRes.status}`)
    assert.match(await delAuditRes.text(), /append-only/i)

    const patchAuditRes = await fetch(
      `${proxy.proxyBaseUrl}/rest/v1/moderation_audit_log?report_id=eq.${encodeURIComponent(body1.reportId)}`,
      {
        method: 'PATCH',
        headers: pgHeaders(SERVICE_ROLE_JWT),
        body: JSON.stringify({ notes: 'tampered' }),
      }
    )
    assert.ok(patchAuditRes.status >= 400, `Expected PATCH on audit log to fail, got ${patchAuditRes.status}`)
    assert.match(await patchAuditRes.text(), /append-only/i)

    // Verify FK ON DELETE RESTRICT blocks deleting an audited report
    const delReportRes = await fetch(
      `${proxy.proxyBaseUrl}/rest/v1/moderation_reports?report_id=eq.${encodeURIComponent(body1.reportId)}`,
      { method: 'DELETE', headers: pgHeaders(SERVICE_ROLE_JWT) }
    )
    assert.ok(delReportRes.status >= 400, `Expected DELETE on audited report to fail, got ${delReportRes.status}`)
  })

  it('2. rejects missing, invalid, expired, unverified, forged, invalid-payload, nonexistent, and unauthorized calls with zero DB writes', async () => {
    const beforeRes = await fetch(`${proxy.proxyBaseUrl}/rest/v1/moderation_reports?select=report_id`, {
      headers: pgHeaders(SERVICE_ROLE_JWT),
    })
    assert.equal(beforeRes.status, 200)
    const countBefore = ((await beforeRes.json()) as any[]).length

    // Missing token -> 401
    const noAuth = await fetch(`${apiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetType: 'user', targetUid: target.uid, reason: 'spam' }),
    })
    assert.equal(noAuth.status, 401)

    // Invalid / malformed token -> 401
    const badAuth = await fetch(`${apiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer invalid.token.here' },
      body: JSON.stringify({ targetType: 'user', targetUid: target.uid, reason: 'spam' }),
    })
    assert.equal(badAuth.status, 401)

    // Expired emulator-shaped token -> 401 TOKEN_EXPIRED
    const expiredToken = mintExpiredEmulatorShapedJwt(reporter.uid, PROJECT_ID)
    const expiredAuth = await fetch(`${apiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${expiredToken}` },
      body: JSON.stringify({ targetType: 'user', targetUid: target.uid, reason: 'spam' }),
    })
    assert.equal(expiredAuth.status, 401)
    assert.equal(((await expiredAuth.json()) as any).code, 'TOKEN_EXPIRED')

    // Unverified synthetic account -> 403 ACCOUNT_UNVERIFIED
    const unverifiedRes = await fetch(`${apiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${unverifiedUser.idToken}` },
      body: JSON.stringify({ targetType: 'user', targetUid: target.uid, reason: 'spam' }),
    })
    assert.equal(unverifiedRes.status, 403)
    assert.equal(((await unverifiedRes.json()) as any).code, 'ACCOUNT_UNVERIFIED')

    // Forged reporterUid -> 403 FORBIDDEN_REPORTER_MISMATCH
    const forgedRes = await fetch(`${apiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reporter.idToken}` },
      body: JSON.stringify({
        reporterUid: target.uid,
        targetType: 'user',
        targetUid: target.uid,
        reason: 'spam',
      }),
    })
    assert.equal(forgedRes.status, 403)

    // Self-report -> 400
    const selfRes = await fetch(`${apiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reporter.idToken}` },
      body: JSON.stringify({ targetType: 'user', targetUid: reporter.uid, reason: 'spam' }),
    })
    assert.equal(selfRes.status, 400)

    // Invalid report payload / category -> 400
    const badPayloadRes = await fetch(`${apiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reporter.idToken}` },
      body: JSON.stringify({ targetType: 'user', targetUid: target.uid, reason: 'not_a_reason' }),
    })
    assert.equal(badPayloadRes.status, 400)

    // Nonexistent target -> 404
    const missingTargetRes = await fetch(`${apiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reporter.idToken}` },
      body: JSON.stringify({
        targetType: 'post',
        targetId: 'post_does_not_exist',
        targetUid: target.uid,
        reason: 'spam',
      }),
    })
    assert.equal(missingTargetRes.status, 404)

    // Non-participant private message report -> 403 (Firestore rules enforced)
    const nonParticipantRes = await fetch(`${apiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reporter.idToken}` },
      body: JSON.stringify({
        targetType: 'message',
        targetId: 'msg_1',
        parentContextId: 'chat_private_other',
        targetUid: target.uid,
        reason: 'harassment',
      }),
    })
    assert.equal(nonParticipantRes.status, 403)

    // Client GET/DELETE on /api/reports -> 403
    assert.equal((await fetch(`${apiBaseUrl}/api/reports`)).status, 403)
    assert.equal((await fetch(`${apiBaseUrl}/api/reports/rpt_1`, { method: 'DELETE' })).status, 403)

    const afterRes = await fetch(`${proxy.proxyBaseUrl}/rest/v1/moderation_reports?select=report_id`, {
      headers: pgHeaders(SERVICE_ROLE_JWT),
    })
    assert.equal(((await afterRes.json()) as any[]).length, countBefore)
  })

  it('3. verifies SQL privilege revocation for anon/authenticated (separate from RLS catalog check) and service_role outbox uniqueness', async () => {
    // NOTE: 401/403 (42501) here proves SQL privilege revocation; RLS relrowsecurity=true
    // and zero permissive pg_policies are verified separately via psql catalog queries in CI.
    for (const [roleName, jwt] of [
      ['anon', ANON_JWT],
      ['authenticated', AUTHENTICATED_JWT],
    ] as const) {
      for (const table of EXPECTED_TABLES) {
        const res = await fetch(`${proxy.proxyBaseUrl}/rest/v1/${table}?limit=1`, {
          headers: pgHeaders(jwt),
        })
        assert.ok(
          res.status === 401 || res.status === 403,
          `Expected ${roleName} access to ${table} to be revoked (401/403), got HTTP ${res.status}`
        )
      }
    }

    // service_role permitted: moderation_report_outbox insert + duplicate rejection (409)
    const uniqueKey = `outbox_e2e_${crypto.randomBytes(6).toString('hex')}`
    const ins1 = await fetch(`${proxy.proxyBaseUrl}/rest/v1/moderation_report_outbox`, {
      method: 'POST',
      headers: pgHeaders(SERVICE_ROLE_JWT),
      body: JSON.stringify({
        report_id: `rpt_obx_1_${crypto.randomBytes(4).toString('hex')}`,
        idempotency_key: uniqueKey,
        payload: { synthetic: true },
        status: 'pending',
      }),
    })
    assert.equal(ins1.status, 201)

    const ins2 = await fetch(`${proxy.proxyBaseUrl}/rest/v1/moderation_report_outbox`, {
      method: 'POST',
      headers: pgHeaders(SERVICE_ROLE_JWT),
      body: JSON.stringify({
        report_id: `rpt_obx_2_${crypto.randomBytes(4).toString('hex')}`,
        idempotency_key: uniqueKey,
        payload: { synthetic: true },
        status: 'pending',
      }),
    })
    assert.equal(ins2.status, 409)
  })

  it('4. fails closed with 503 during durable SQL outage and reconciles non-prod outbox idempotently', async () => {
    // Fail-closed 503 when requireDurableStore: true and SQL is unreachable
    const downApp = express()
    downApp.use(express.json())
    downApp.use(
      '/api',
      createReportingRouter({
        store: new PostgresRestModerationReportStore('http://127.0.0.1:1', SERVICE_ROLE_JWT),
        outbox: new FileReportOutboxStore(path.join(tempDir, 'down-outbox-unused.json')),
        targetVerifier: new EmulatorFirestoreReportTargetVerifier(
          env.firestoreHost,
          env.firestorePort,
          PROJECT_ID
        ),
        requireDurableStore: true,
      })
    )
    const downServer = http.createServer(downApp)
    await new Promise<void>((resolve) => downServer.listen(0, '127.0.0.1', resolve))
    try {
      const downUrl = `http://127.0.0.1:${(downServer.address() as AddressInfo).port}`
      const res503 = await fetch(`${downUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${outboxReporter.idToken}` },
        body: JSON.stringify({ targetType: 'user', targetUid: target.uid, reason: 'spam' }),
      })
      assert.equal(res503.status, 503)
      assert.equal(res503.headers.get('retry-after'), '30')
      const body503 = (await res503.json()) as any
      assert.equal(body503.code, 'DURABLE_STORAGE_UNAVAILABLE')
      assert.equal(body503.retryable, true)
    } finally {
      await new Promise<void>((resolve) => downServer.close(() => resolve()))
    }

    // Non-prod fallback queues in isolated temp outbox (202), deduplicates (200), then reconciles
    const payload = {
      targetType: 'user',
      targetUid: target.uid,
      reason: 'scam_fraud',
      details: 'Outbox fallback synthetic test.',
    }
    const q1 = await fetch(`${outageApiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${outboxReporter.idToken}` },
      body: JSON.stringify(payload),
    })
    assert.equal(q1.status, 202)
    const q1Body = (await q1.json()) as any
    assert.equal(q1Body.ingestionStatus, 'queued_outbox')

    const q2 = await fetch(`${outageApiBaseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${outboxReporter.idToken}` },
      body: JSON.stringify(payload),
    })
    assert.equal(q2.status, 200)
    const q2Body = (await q2.json()) as any
    assert.equal(q2Body.duplicate, true)
    assert.equal(q2Body.reportId, q1Body.reportId)
    assert.equal(q2Body.ingestionStatus, 'queued_outbox')

    // Immediate reconciliation must respect the 30-second retry backoff window
    const beforeBackoff = await reconcileReportOutbox({ store, outbox: devOutbox, limit: 10 })
    assert.equal(beforeBackoff.processed, 0)
    assert.equal(beforeBackoff.ingested, 0)
    assert.equal(beforeBackoff.duplicates, 0)
    assert.equal(beforeBackoff.failed, 0)
    assert.equal(beforeBackoff.remaining, 1)

    // Advance past OUTBOX_BASE_BACKOFF_MS (30s) to reconcile the queued entry
    const summary = await reconcileReportOutbox({
      store,
      outbox: devOutbox,
      limit: 10,
      nowMs: Date.now() + 60_000,
    })
    assert.equal(summary.processed, 1)
    assert.equal(summary.ingested, 1)
    assert.equal(summary.duplicates, 0)
    assert.equal(summary.failed, 0)
    assert.equal(summary.remaining, 0)

    // Confirm exactly one persisted report (no duplicate report created)
    const reportRowsRes = await fetch(
      `${proxy.proxyBaseUrl}/rest/v1/moderation_reports?report_id=eq.${encodeURIComponent(q1Body.reportId)}`,
      { headers: pgHeaders(SERVICE_ROLE_JWT) }
    )
    assert.equal(reportRowsRes.status, 200)
    const reportRows = (await reportRowsRes.json()) as any[]
    assert.equal(reportRows.length, 1)

    const byReporterRes = await fetch(
      `${proxy.proxyBaseUrl}/rest/v1/moderation_reports?reporter_uid=eq.${encodeURIComponent(outboxReporter.uid)}`,
      { headers: pgHeaders(SERVICE_ROLE_JWT) }
    )
    assert.equal(byReporterRes.status, 200)
    const byReporterRows = (await byReporterRes.json()) as any[]
    assert.equal(byReporterRows.length, 1)
    assert.equal(byReporterRows[0].report_id, q1Body.reportId)

    // Confirm exactly one 'ingested' audit row attributed to system:outbox_reconciler
    const auditAfter = await store.listAuditForReport(q1Body.reportId)
    assert.equal(auditAfter.length, 1)
    assert.equal(auditAfter[0].action, 'ingested')
    assert.equal(auditAfter[0].actorUid, 'system:outbox_reconciler')
  })
})
