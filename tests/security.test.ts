import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import { after, before, beforeEach, describe, it } from 'node:test'
import express from 'express'
import WebSocket from 'ws'
import os from 'node:os'
import path from 'node:path'
import {
  clearLiveTicketsForTest,
  consumeLiveTicket,
  createRequiredFirebaseAuth,
  issueLiveTicket,
  optionalFirebaseAuth,
  setTestTokenVerifier,
  verifyFirebaseIdToken,
  type VerifiedAuthUser,
} from '../server/firebaseAuth.ts'
import {
  evaluateCallSignalingPermission,
  invalidateBlockEdgeCache,
  isValidWebRtcSdp,
  makeBlockEdgeId,
  setTestSignalingAuthzProvider,
  type CallSessionStatus,
  type CallSignalingEventType,
} from '../server/firestoreAuthz.ts'
import { cleanupTerminalCallDocuments } from '../server/callCleanup.ts'
import {
  createCredentialsAuthRouter,
  FileCredentialStore,
  migrateFileCredentialsToStore,
  PostgresRestCredentialStore,
  RedisRestCredentialStore,
  type CredentialRecord,
} from '../server/credentialsAuth.ts'
import {
  enforceHttpRateLimit,
  InMemoryRateLimitStore,
  RATE_LIMIT_POLICIES,
  RedisRestRateLimitStore,
  setRateLimitStore,
} from '../server/rateLimit.ts'
import {
  attachWebSocketUpgradeBridge,
  resolveTrustedClientIp,
} from '../server/realtimeSignaling.ts'
import {
  evaluateProductionReadiness,
  isAuthorizedReadinessRequest,
  toPublicReadinessSummary,
} from '../server/readiness.ts'
import {
  createReportingRouter,
  FileReportOutboxStore,
  InMemoryModerationReportStore,
  PostgresRestModerationReportStore,
  reconcileReportOutbox,
  UnconfiguredModerationReportStore,
  type ReportTargetVerifier,
} from '../server/reporting.ts'
import {
  buildEvidenceRef,
  classifyReportSeverity,
  REPORT_CATEGORY_LIST,
} from '../src/lib/safetyConstants.ts'
import {
  createAdminModerationRouter,
  InMemoryAdminModerationStore,
  PostgresRestAdminModerationStore,
  type AdminModerationReport,
} from '../server/adminModeration.ts'
import {
  computeEnforcementIdempotencyKey,
  FirestoreAdminRestContentRemovalExecutor,
  resolveEnforcementTarget,
  UnconfiguredContentRemovalExecutor,
} from '../server/contentEnforcement.ts'

function generateTestJwtKeyPair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  return { privateKey, publicKey }
}

function signTestJwt(
  privateKey: string,
  payload: Record<string, unknown>,
  kid = 'test-kid-1'
): string {
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })).toString(
    'base64url'
  )
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const signer = crypto.createSign('RSA-SHA256')
  signer.update(`${headerB64}.${payloadB64}`)
  signer.end()
  const sigB64 = signer.sign(privateKey).toString('base64url')
  return `${headerB64}.${payloadB64}.${sigB64}`
}

function makeVerifiedUser(overrides: Partial<VerifiedAuthUser> = {}): VerifiedAuthUser {
  const nowSec = Math.floor(Date.now() / 1000)
  return {
    uid: 'user_alice',
    email: 'alice@example.com',
    emailVerified: true,
    phoneNumber: '',
    signInProvider: 'google.com',
    isAnonymous: false,
    isVerifiedAccount: true,
    issuedAtSec: nowSec - 60,
    expiresAtSec: nowSec + 3600,
    idToken: 'token-alice',
    ...overrides,
  }
}

async function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const onOpen = () => {
      cleanup()
      resolve(ws)
    }
    const onErr = (err: Error) => {
      cleanup()
      reject(err)
    }
    const cleanup = () => {
      ws.off('open', onOpen)
      ws.off('error', onErr)
    }
    ws.on('open', onOpen)
    ws.on('error', onErr)
  })
}

async function nextWsJson(ws: WebSocket, timeoutMs = 2000): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('Timed out waiting for WebSocket message'))
    }, timeoutMs)
    const onMsg = (data: WebSocket.RawData) => {
      cleanup()
      resolve(JSON.parse(data.toString()))
    }
    const onClose = (code: number) => {
      cleanup()
      reject(new Error(`WebSocket closed early (${code})`))
    }
    const cleanup = () => {
      clearTimeout(timer)
      ws.off('message', onMsg)
      ws.off('close', onClose)
    }
    ws.on('message', onMsg)
    ws.on('close', onClose)
  })
}

async function waitForWsClose(ws: WebSocket, timeoutMs = 2000): Promise<number> {
  if (ws.readyState === WebSocket.CLOSED) return 1000
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WS close')), timeoutMs)
    ws.once('close', (code) => {
      clearTimeout(timer)
      resolve(code)
    })
  })
}

describe('TravelMate Phase 2 Security Suite', () => {
  const rsa = generateTestJwtKeyPair()
  const testProjectId = 'travelmate-test-proj'
  let server: http.Server
  let baseUrl = ''
  let wsBaseUrl = ''
  let liveSessionsStarted = 0

  const validTokens = new Map<string, VerifiedAuthUser>()
  const blockedPairs = new Set<string>()

  before(async () => {
    setTestTokenVerifier(async (token) => {
      const user = validTokens.get(token)
      if (!user) {
        const err = new Error('Invalid or expired authentication token.') as Error & {
          code: string
          status: number
        }
        err.code = token.includes('expired') ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID'
        err.status = 401
        // Throw standard AuthVerificationError shape matched via optionalFirebaseAuth
        const { AuthVerificationError } = await import('../server/firebaseAuth.ts')
        throw new AuthVerificationError(
          token.includes('expired') ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID',
          err.message,
          401
        )
      }
      return { ...user, idToken: token }
    })

    setTestSignalingAuthzProvider({
      async verifyChatMembership({ chatId, senderUid, targetUid }) {
        if (blockedPairs.has(makeBlockEdgeId(senderUid, targetUid))) {
          return {
            allowed: false,
            code: 'BLOCKED',
            reason: 'Communication is blocked between these users.',
          }
        }
        const allowed =
          chatId === 'chat_alice_bob' &&
          ((senderUid === 'user_alice' && targetUid === 'user_bob') ||
            (senderUid === 'user_bob' && targetUid === 'user_alice'))
        return allowed
          ? { allowed: true }
          : { allowed: false, code: 'FORBIDDEN', reason: 'Not a member of this conversation.' }
      },
      async verifyCallParticipation({ callId, senderUid, targetUid }) {
        if (blockedPairs.has(makeBlockEdgeId(senderUid, targetUid))) {
          return {
            allowed: false,
            code: 'BLOCKED',
            reason: 'Communication is blocked between these users.',
          }
        }
        const allowed =
          callId === 'call_alice_bob' &&
          ((senderUid === 'user_alice' && targetUid === 'user_bob') ||
            (senderUid === 'user_bob' && targetUid === 'user_alice'))
        return allowed
          ? { allowed: true }
          : { allowed: false, code: 'FORBIDDEN', reason: 'Not a participant of this call.' }
      },
    })

    const app = express()
    app.use(express.json({ limit: '1mb' }))

    app.post('/api/live/ticket', createRequiredFirebaseAuth({ requireVerified: true }), (req, res) => {
      const issued = issueLiveTicket(req.authUser!)
      res.setHeader('Cache-Control', 'no-store')
      res.json(issued)
    })

    app.use(['/api/gemini', '/api/nav'], optionalFirebaseAuth)

    app.post('/api/gemini/generate', async (req, res) => {
      const ok = await enforceHttpRateLimit(
        req,
        res,
        [
          {
            policy: req.authUser
              ? { name: 'test_ai_user', limit: 3, windowMs: 60_000 }
              : { name: 'test_ai_guest', limit: 2, windowMs: 60_000 },
            key: req.authUser ? `uid:${req.authUser.uid}` : `ip:${req.ip}`,
          },
        ],
        'Rate limit reached.'
      )
      if (!ok) return
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : ''
      if (!prompt) {
        res.status(400).json({ error: 'A prompt or message is required.' })
        return
      }
      res.json({ ok: true, uid: req.authUser?.uid || null })
    })

    app.post('/api/nav/route', (req, res) => {
      const rawWaypoints = Array.isArray(req.body?.waypoints) ? req.body.waypoints : []
      const valid = rawWaypoints.filter(
        (w: any) =>
          Number.isFinite(Number(w?.lat)) &&
          Number.isFinite(Number(w?.lng)) &&
          Number(w.lat) >= -90 &&
          Number(w.lat) <= 90 &&
          Number(w.lng) >= -180 &&
          Number(w.lng) <= 180
      )
      if (valid.length < 2) {
        res.status(400).json({ error: 'At least 2 valid waypoints are required.' })
        return
      }
      res.json({ ok: true })
    })

    app.get('/api/nav/reverse', (req, res) => {
      const lat = Number(req.query?.lat)
      const lng = Number(req.query?.lng)
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        res.status(400).json({ error: 'Invalid coordinates' })
        return
      }
      res.json({ ok: true })
    })

    server = http.createServer(app)
    attachWebSocketUpgradeBridge(server, async (clientWs, ctx) => {
      liveSessionsStarted += 1
      clientWs.on('message', async (raw) => {
        const parsed = JSON.parse(raw.toString())
        const ok = await ctx.checkMessageQuota()
        if (!ok) return
        if (parsed.text) {
          clientWs.send(JSON.stringify({ echoed: parsed.text, uid: ctx.user.uid }))
        }
      })
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    const addr = server.address() as { port: number }
    baseUrl = `http://127.0.0.1:${addr.port}`
    wsBaseUrl = `ws://127.0.0.1:${addr.port}`
  })

  beforeEach(() => {
    setRateLimitStore(new InMemoryRateLimitStore())
    clearLiveTicketsForTest()
    blockedPairs.clear()
    liveSessionsStarted = 0
    validTokens.clear()
    validTokens.set('tok_alice', makeVerifiedUser({ uid: 'user_alice', email: 'alice@example.com' }))
    validTokens.set('tok_bob', makeVerifiedUser({ uid: 'user_bob', email: 'bob@example.com' }))
    validTokens.set('tok_eve', makeVerifiedUser({ uid: 'user_eve', email: 'eve@example.com' }))
    validTokens.set(
      'tok_unverified',
      makeVerifiedUser({
        uid: 'user_unverified',
        emailVerified: false,
        signInProvider: 'password',
        isVerifiedAccount: false,
      })
    )
  })

  after(async () => {
    setTestTokenVerifier(null)
    setTestSignalingAuthzProvider(null)
    ;(server as any).closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  it('1. verifies RS256 Firebase JWT cryptography and rejects expired, wrong-aud, and tampered tokens', async () => {
    const nowSec = Math.floor(Date.now() / 1000)
    const certs = { 'test-kid-1': rsa.publicKey }

    const validJwt = signTestJwt(rsa.privateKey, {
      iss: `https://securetoken.google.com/${testProjectId}`,
      aud: testProjectId,
      sub: 'uid_crypto_ok',
      iat: nowSec - 30,
      auth_time: nowSec - 30,
      exp: nowSec + 300,
      email: 'ok@example.com',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    const verified = await verifyFirebaseIdToken(validJwt, {
      projectId: testProjectId,
      certsOverride: certs,
    })
    assert.equal(verified.uid, 'uid_crypto_ok')
    assert.equal(verified.isVerifiedAccount, true)

    const expiredJwt = signTestJwt(rsa.privateKey, {
      iss: `https://securetoken.google.com/${testProjectId}`,
      aud: testProjectId,
      sub: 'uid_expired',
      iat: nowSec - 3600,
      auth_time: nowSec - 3600,
      exp: nowSec - 120,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    await assert.rejects(
      () => verifyFirebaseIdToken(expiredJwt, { projectId: testProjectId, certsOverride: certs }),
      /expired/i
    )

    const wrongAudJwt = signTestJwt(rsa.privateKey, {
      iss: `https://securetoken.google.com/${testProjectId}`,
      aud: 'different-project',
      sub: 'uid_bad_aud',
      iat: nowSec - 30,
      auth_time: nowSec - 30,
      exp: nowSec + 300,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    await assert.rejects(
      () => verifyFirebaseIdToken(wrongAudJwt, { projectId: testProjectId, certsOverride: certs }),
      /audience/i
    )

    const tampered = validJwt.slice(0, -4) + 'AAAA'
    await assert.rejects(
      () => verifyFirebaseIdToken(tampered, { projectId: testProjectId, certsOverride: certs }),
      /signature/i
    )
  })

  it('2. rejects missing, malformed, invalid, expired, and unverified auth on HTTP endpoints', async () => {
    const missing = await fetch(`${baseUrl}/api/live/ticket`, { method: 'POST' })
    assert.equal(missing.status, 401)

    const malformed = await fetch(`${baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { Authorization: 'Basic abc123' },
    })
    assert.equal(malformed.status, 401)

    const invalid = await fetch(`${baseUrl}/api/gemini/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer not_valid' },
      body: JSON.stringify({ prompt: 'Hi' }),
    })
    assert.equal(invalid.status, 401)

    const expired = await fetch(`${baseUrl}/api/gemini/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_expired_123' },
      body: JSON.stringify({ prompt: 'Hi' }),
    })
    assert.equal(expired.status, 401)

    const unverified = await fetch(`${baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok_unverified' },
    })
    assert.equal(unverified.status, 403)
  })

  it('3. enforces strict single-use live ticket auth and rejects query-string tokens on /live', async () => {
    // Reject query-string auth attempt
    await assert.rejects(() => openWs(`${wsBaseUrl}/live?token=tok_alice`))
    await assert.rejects(() => openWs(`${wsBaseUrl}/ws/chat?idToken=tok_alice`))
    assert.equal(liveSessionsStarted, 0)

    // Issue single-use ticket via Bearer-authenticated endpoint
    const ticketRes = await fetch(`${baseUrl}/api/live/ticket`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok_alice' },
    })
    assert.equal(ticketRes.status, 200)
    assert.equal(ticketRes.headers.get('cache-control'), 'no-store')
    const { ticket } = (await ticketRes.json()) as { ticket: string }
    assert.ok(ticket && ticket.length > 20)

    // Unauthenticated live message must be rejected without starting Gemini Live session
    const unauthWs = await openWs(`${wsBaseUrl}/live`)
    unauthWs.send(JSON.stringify({ text: 'bypass' }))
    const unauthResp = await nextWsJson(unauthWs)
    assert.equal(unauthResp.type, 'auth:error')
    assert.equal(await waitForWsClose(unauthWs), 4001)
    assert.equal(liveSessionsStarted, 0)

    // Valid ticket succeeds once
    const ws1 = await openWs(`${wsBaseUrl}/live`)
    ws1.send(JSON.stringify({ type: 'auth', ticket }))
    const ok1 = await nextWsJson(ws1)
    assert.equal(ok1.type, 'auth:ok')
    assert.equal(ok1.uid, 'user_alice')
    assert.equal(liveSessionsStarted, 1)

    // Replaying the same ticket MUST fail
    const wsReplay = await openWs(`${wsBaseUrl}/live`)
    wsReplay.send(JSON.stringify({ type: 'auth', ticket }))
    const replayResp = await nextWsJson(wsReplay)
    assert.equal(replayResp.type, 'auth:error')
    assert.equal(await waitForWsClose(wsReplay), 4001)
    assert.equal(liveSessionsStarted, 1)

    // Second concurrent connection for same user allowed (max = 2)
    const ws2 = await openWs(`${wsBaseUrl}/live`)
    ws2.send(JSON.stringify({ type: 'auth', idToken: 'tok_alice' }))
    assert.equal((await nextWsJson(ws2)).type, 'auth:ok')

    // Third concurrent connection exceeds per-user cap (max = 2)
    const ws3 = await openWs(`${wsBaseUrl}/live`)
    ws3.send(JSON.stringify({ type: 'auth', idToken: 'tok_alice' }))
    const limitResp = await nextWsJson(ws3)
    assert.equal(limitResp.code, 'CONNECTION_LIMIT')
    assert.equal(await waitForWsClose(ws3), 4008)

    // Closing ws1 releases slot so a new connection succeeds (cleanup verification)
    ws1.close()
    await waitForWsClose(ws1)
    const ws4 = await openWs(`${wsBaseUrl}/live`)
    ws4.send(JSON.stringify({ type: 'auth', idToken: 'tok_alice' }))
    assert.equal((await nextWsJson(ws4)).type, 'auth:ok')

    ws2.close()
    ws4.close()
  })

  it('4. blocks cross-user chat messaging and unauthorized call signaling while overwriting spoofed fromUid', async () => {
    const aliceWs = await openWs(`${wsBaseUrl}/ws/chat`)
    const bobWs = await openWs(`${wsBaseUrl}/ws/chat`)
    const eveWs = await openWs(`${wsBaseUrl}/ws/chat`)

    const aliceAuthP = nextWsJson(aliceWs)
    const bobAuthP = nextWsJson(bobWs)
    const eveAuthP = nextWsJson(eveWs)

    aliceWs.send(JSON.stringify({ type: 'auth', idToken: 'tok_alice' }))
    bobWs.send(JSON.stringify({ type: 'auth', idToken: 'tok_bob' }))
    eveWs.send(JSON.stringify({ type: 'auth', idToken: 'tok_eve' }))

    assert.equal((await aliceAuthP).type, 'auth:ok')
    assert.equal((await bobAuthP).type, 'auth:ok')
    assert.equal((await eveAuthP).type, 'auth:ok')

    // Eve attempts unauthorized chat:message into Alice & Bob's chat
    const eveChatDenyP = nextWsJson(eveWs)
    eveWs.send(
      JSON.stringify({
        type: 'chat:message',
        fromUid: 'user_alice', // spoofed sender!
        targetUid: 'user_bob',
        chatId: 'chat_alice_bob',
        messageId: 'msg_evil_1',
        text: 'Spoofed message',
      })
    )
    const eveChatDeny = await eveChatDenyP
    assert.equal(eveChatDeny.type, 'signal:error')
    assert.equal(eveChatDeny.code, 'FORBIDDEN')

    // Eve attempts unauthorized call:offer targeting Bob
    const eveCallDenyP = nextWsJson(eveWs)
    eveWs.send(
      JSON.stringify({
        type: 'call:offer',
        targetUid: 'user_bob',
        callId: 'call_alice_bob',
        chatId: 'chat_alice_bob',
        sdp: 'v=0',
      })
    )
    const eveCallDeny = await eveCallDenyP
    assert.equal(eveCallDeny.type, 'signal:error')
    assert.equal(eveCallDeny.code, 'FORBIDDEN')

    // Legitimate Alice -> Bob message succeeds and enforces server-verified fromUid even if client spoofs
    const bobReceivedP = nextWsJson(bobWs)
    aliceWs.send(
      JSON.stringify({
        type: 'chat:message',
        fromUid: 'user_eve', // attempted spoof ignored!
        targetUid: 'user_bob',
        chatId: 'chat_alice_bob',
        messageId: 'msg_ok_1',
        text: 'Hey Bob!',
      })
    )
    const bobReceived = await bobReceivedP
    assert.equal(bobReceived.type, 'chat:message')
    assert.equal(bobReceived.fromUid, 'user_alice')
    assert.equal(bobReceived.text, 'Hey Bob!')

    // Legitimate Alice -> Bob call:hangup succeeds
    const bobCallP = nextWsJson(bobWs)
    aliceWs.send(
      JSON.stringify({
        type: 'call:hangup',
        targetUid: 'user_bob',
        callId: 'call_alice_bob',
        chatId: 'chat_alice_bob',
      })
    )
    const bobCall = await bobCallP
    assert.equal(bobCall.type, 'call:hangup')
    assert.equal(bobCall.fromUid, 'user_alice')

    aliceWs.close()
    bobWs.close()
    eveWs.close()
    await Promise.all([waitForWsClose(aliceWs), waitForWsClose(bobWs), waitForWsClose(eveWs)])
  })

  it('5. enforces rate limiting with HTTP 429 and Retry-After header', async () => {
    const r1 = await fetch(`${baseUrl}/api/gemini/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Hello 1' }),
    })
    assert.equal(r1.status, 200)
    assert.equal(r1.headers.get('x-ratelimit-limit'), '2')

    const r2 = await fetch(`${baseUrl}/api/gemini/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Hello 2' }),
    })
    assert.equal(r2.status, 200)

    const r3 = await fetch(`${baseUrl}/api/gemini/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Hello 3' }),
    })
    assert.equal(r3.status, 429)
    assert.ok(Number(r3.headers.get('retry-after')) >= 1)

    // Verify authenticated user has separate quota from guest
    const rAuth = await fetch(`${baseUrl}/api/gemini/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_alice' },
      body: JSON.stringify({ prompt: 'Hello auth' }),
    })
    assert.equal(rAuth.status, 200)
    assert.equal(rAuth.headers.get('x-ratelimit-limit'), '3')
  })

  it('6. rejects invalid request parameters with HTTP 400', async () => {
    const emptyPrompt = await fetch(`${baseUrl}/api/gemini/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_alice' },
      body: JSON.stringify({ prompt: '   ' }),
    })
    assert.equal(emptyPrompt.status, 400)

    const badRoute = await fetch(`${baseUrl}/api/nav/route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ waypoints: [{ lat: 999, lng: 0 }, { lat: 18.5, lng: 73.8 }] }),
    })
    assert.equal(badRoute.status, 400)

    const badReverse = await fetch(`${baseUrl}/api/nav/reverse?lat=-95&lng=185`)
    assert.equal(badReverse.status, 400)
  })

  it('7. enforces atomic ticket expiry helper and per-user like invariants in firestore.rules', () => {
    const expiredTicket = issueLiveTicket(makeVerifiedUser(), 5_000)
    assert.ok(consumeLiveTicket(expiredTicket.ticket))
    // Replay returns null immediately
    assert.equal(consumeLiveTicket(expiredTicket.ticket), null)

    const rules = fs.readFileSync('firestore.rules', 'utf8')
    // Author unrestricted update list must NOT contain likesCount
    const authorUpdateMatch = rules.match(
      /existing\(\)\.authorUid == request\.auth\.uid[\s\S]{0,400}affectedKeys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/
    )
    assert.ok(authorUpdateMatch, 'Could not locate sharedFeed author update allowlist')
    assert.ok(
      !authorUpdateMatch[1].includes("'likesCount'"),
      'Author update allowlist must not permit direct likesCount modification'
    )

    // Both item and comment likes must enforce exists/existsAfter and getAfter synchronization
    assert.ok(rules.includes('match /likes/{likeUid}'))
    assert.ok(rules.includes('existsAfter(/databases/$(database)/documents/sharedFeed/$(itemId)/likes/$(request.auth.uid))'))
    assert.ok(
      rules.includes(
        'existsAfter(/databases/$(database)/documents/sharedFeed/$(itemId)/comments/$(commentId)/likes/$(request.auth.uid))'
      )
    )
    assert.ok(rules.includes('allow update: if false;'))
    assert.ok(RATE_LIMIT_POLICIES.liveSessionsPerHour().limit >= 1)
  })

  it('8. rejects alg:none, HS256 downgrade, unsigned tokens, non-string tokens, and future nbf', async () => {
    const nowSec = Math.floor(Date.now() / 1000)
    const certs = { 'test-kid-1': rsa.publicKey }

    const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
    const basePayload = Buffer.from(
      JSON.stringify({
        iss: `https://securetoken.google.com/${testProjectId}`,
        aud: testProjectId,
        sub: 'uid_downgrade',
        iat: nowSec - 10,
        auth_time: nowSec - 10,
        exp: nowSec + 300,
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
    ).toString('base64url')
    await assert.rejects(
      () => verifyFirebaseIdToken(`${noneHeader}.${basePayload}.`, { projectId: testProjectId, certsOverride: certs }),
      /unsupported/i
    )

    const hsHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: 'test-kid-1' })).toString('base64url')
    const hsSig = crypto.createHmac('sha256', rsa.publicKey).update(`${hsHeader}.${basePayload}`).digest('base64url')
    await assert.rejects(
      () => verifyFirebaseIdToken(`${hsHeader}.${basePayload}.${hsSig}`, { projectId: testProjectId, certsOverride: certs }),
      /unsupported/i
    )

    // Non-string input must be rejected cleanly
    await assert.rejects(
      () => verifyFirebaseIdToken({ toString: () => 'fake' } as any, { projectId: testProjectId, certsOverride: certs }),
      /invalid/i
    )

    // Future nbf must be rejected
    const futureNbfJwt = signTestJwt(rsa.privateKey, {
      iss: `https://securetoken.google.com/${testProjectId}`,
      aud: testProjectId,
      sub: 'uid_nbf',
      iat: nowSec - 10,
      nbf: nowSec + 120,
      auth_time: nowSec - 10,
      exp: nowSec + 600,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    await assert.rejects(
      () => verifyFirebaseIdToken(futureNbfJwt, { projectId: testProjectId, certsOverride: certs }),
      /not yet valid/i
    )
  })

  it('9. prevents X-Forwarded-For leftmost IP spoofing on WebSocket upgrades', () => {
    const req1 = {
      headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.50' },
      socket: { remoteAddress: '10.0.0.1' },
    } as unknown as http.IncomingMessage
    assert.equal(resolveTrustedClientIp(req1, 1), '203.0.113.50')

    const req2 = {
      headers: { 'x-forwarded-for': '9.9.9.9, 8.8.8.8, 198.51.100.10' },
      socket: { remoteAddress: '10.0.0.1' },
    } as unknown as http.IncomingMessage
    assert.equal(resolveTrustedClientIp(req2, 1), '198.51.100.10')
    assert.equal(resolveTrustedClientIp(req2, 2), '8.8.8.8')
    assert.equal(resolveTrustedClientIp(req2, 0), '10.0.0.1')
  })

  it('10. enforces maximum /live session lifetime and releases slot on auto-close', async () => {
    const shortServer = http.createServer()
    attachWebSocketUpgradeBridge(shortServer, () => {}, { maxLiveSessionDurationMs: 120 })
    await new Promise<void>((resolve) => shortServer.listen(0, '127.0.0.1', () => resolve()))
    const port = (shortServer.address() as { port: number }).port
    try {
      const ws = await openWs(`ws://127.0.0.1:${port}/live`)
      const authOkP = nextWsJson(ws)
      ws.send(JSON.stringify({ type: 'auth', idToken: 'tok_alice' }))
      assert.equal((await authOkP).type, 'auth:ok')

      const expiredMsg = await nextWsJson(ws, 1500)
      assert.equal(expiredMsg.code, 'SESSION_EXPIRED')
      assert.equal(await waitForWsClose(ws, 1500), 4008)
    } finally {
      ;(shortServer as any).closeAllConnections?.()
      await new Promise<void>((resolve) => shortServer.close(() => resolve()))
    }
  })

  it('11. blocks all messaging, typing, read, and call signaling events in both directions when blocked', async () => {
    blockedPairs.add(makeBlockEdgeId('user_alice', 'user_bob'))
    invalidateBlockEdgeCache('user_alice', 'user_bob')

    const aliceWs = await openWs(`${wsBaseUrl}/ws/chat`)
    const bobWs = await openWs(`${wsBaseUrl}/ws/chat`)
    const aAuth = nextWsJson(aliceWs)
    const bAuth = nextWsJson(bobWs)
    aliceWs.send(JSON.stringify({ type: 'auth', idToken: 'tok_alice' }))
    bobWs.send(JSON.stringify({ type: 'auth', idToken: 'tok_bob' }))
    assert.equal((await aAuth).type, 'auth:ok')
    assert.equal((await bAuth).type, 'auth:ok')

    const blockedEvents = [
      { type: 'chat:message', targetUid: 'user_bob', chatId: 'chat_alice_bob', messageId: 'm1', text: 'Hi' },
      { type: 'chat:typing', targetUid: 'user_bob', chatId: 'chat_alice_bob', isTyping: true },
      { type: 'chat:read', targetUid: 'user_bob', chatId: 'chat_alice_bob' },
      { type: 'call:offer', targetUid: 'user_bob', callId: 'call_alice_bob', chatId: 'chat_alice_bob', sdp: 'v=0' },
      { type: 'call:answer', targetUid: 'user_bob', callId: 'call_alice_bob', chatId: 'chat_alice_bob', sdp: 'v=0' },
      { type: 'call:ice', targetUid: 'user_bob', callId: 'call_alice_bob', chatId: 'chat_alice_bob', candidate: 'cand' },
      { type: 'call:hangup', targetUid: 'user_bob', callId: 'call_alice_bob', chatId: 'chat_alice_bob' },
    ]
    for (const ev of blockedEvents) {
      const errP = nextWsJson(aliceWs)
      aliceWs.send(JSON.stringify(ev))
      const err = await errP
      assert.equal(err.type, 'signal:error')
      assert.equal(err.code, 'BLOCKED', `Expected BLOCKED for ${ev.type}`)
    }

    // Reverse direction (blocker -> blocked) must also be blocked on existing conversation
    const bobErrP = nextWsJson(bobWs)
    bobWs.send(
      JSON.stringify({
        type: 'chat:message',
        targetUid: 'user_alice',
        chatId: 'chat_alice_bob',
        messageId: 'm_rev',
        text: 'Reverse test',
      })
    )
    const bobErr = await bobErrP
    assert.equal(bobErr.code, 'BLOCKED')

    aliceWs.close()
    bobWs.close()
    await Promise.all([waitForWsClose(aliceWs), waitForWsClose(bobWs)])
  })

  it('12. shares distributed rate limits across instances via Redis REST and tightens fallback during outage', async () => {
    const kv = new Map<string, string>()
    let failRedis = false
    const mockRedis = http.createServer((req, res) => {
      if (req.headers.authorization !== 'Bearer secret-test-token') {
        res.writeHead(401)
        res.end()
        return
      }
      if (failRedis) {
        res.writeHead(503)
        res.end('down')
        return
      }
      let body = ''
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => {
        const cmds = JSON.parse(body || '[]') as Array<Array<string | number>>
        const out = cmds.map((cmd) => {
          const op = String(cmd[0]).toUpperCase()
          const key = String(cmd[1] || '')
          if (op === 'INCR') {
            const next = (Number(kv.get(key)) || 0) + 1
            kv.set(key, String(next))
            return { result: next }
          }
          if (op === 'GET') {
            return { result: kv.has(key) ? kv.get(key) : null }
          }
          if (op === 'SET') {
            kv.set(key, String(cmd[2] || ''))
            return { result: 'OK' }
          }
          if (op === 'DEL') {
            kv.delete(key)
            return { result: 1 }
          }
          return { result: 1 }
        })
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(out))
      })
    })
    await new Promise<void>((resolve) => mockRedis.listen(0, '127.0.0.1', () => resolve()))
    const port = (mockRedis.address() as { port: number }).port
    const redisUrl = `http://127.0.0.1:${port}`

    try {
      const instanceA = new RedisRestRateLimitStore(redisUrl, 'secret-test-token')
      const instanceB = new RedisRestRateLimitStore(redisUrl, 'secret-test-token')

      // Limit = 4 across BOTH instances combined
      assert.equal((await instanceA.increment('auth_fail_user:bob', 60_000, 4)).allowed, true)
      assert.equal((await instanceB.increment('auth_fail_user:bob', 60_000, 4)).allowed, true)
      assert.equal((await instanceA.increment('auth_fail_user:bob', 60_000, 4)).allowed, true)
      assert.equal((await instanceB.increment('auth_fail_user:bob', 60_000, 4)).allowed, true)
      // 5th request hits limit on instance A even though A only handled 2 requests locally!
      const fifth = await instanceA.increment('auth_fail_user:bob', 60_000, 4)
      assert.equal(fifth.allowed, false)
      assert.equal(fifth.degraded, false)

      // peek() sees exhausted distributed counter
      const peeked = await instanceB.peek('auth_fail_user:bob', 4, 60_000)
      assert.equal(peeked.allowed, false)

      // Redis outage MUST enforce stricter degraded fallback (50% of limit = 2 for auth_fail_*)
      failRedis = true
      const d1 = await instanceA.increment('auth_fail_user:outage', 60_000, 4)
      const d2 = await instanceA.increment('auth_fail_user:outage', 60_000, 4)
      const d3 = await instanceA.increment('auth_fail_user:outage', 60_000, 4)
      assert.equal(d1.degraded, true)
      assert.equal(d1.limit, 2)
      assert.equal(d2.allowed, true)
      assert.equal(d3.allowed, false)
      assert.ok(instanceA.getStats().degradedCalls >= 3)
    } finally {
      ;(mockRedis as any).closeAllConnections?.()
      await new Promise<void>((resolve) => mockRedis.close(() => resolve()))
    }
  })

  it('13. persists credentials across instances, verifies & re-hashes legacy scrypt, migrates safely, and resists enumeration/brute-force', async () => {
    const kv = new Map<string, string>()
    const pgRows = new Map<string, Record<string, any>>()
    const mockBackend = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      let body = ''
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => {
        if (url.pathname === '/pipeline') {
          const cmds = JSON.parse(body || '[]') as Array<Array<string>>
          const out = cmds.map((cmd) => {
            const op = cmd[0]
            if (op === 'GET') return { result: kv.get(cmd[1]) ?? null }
            if (op === 'SET') {
              kv.set(cmd[1], cmd[2])
              return { result: 'OK' }
            }
            if (op === 'DEL') {
              kv.delete(cmd[1])
              return { result: 1 }
            }
            return { result: null }
          })
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(out))
          return
        }
        if (url.pathname.startsWith('/rest/v1/username_credentials')) {
          if (req.method === 'POST') {
            const row = JSON.parse(body)
            pgRows.set(row.uid, row)
            res.writeHead(201)
            res.end()
            return
          }
          const uidFilter = url.searchParams.get('uid')?.replace(/^eq\./, '')
          const unameFilter = url.searchParams.get('username_lower')?.replace(/^eq\./, '')
          const matches = Array.from(pgRows.values()).filter(
            (r) => (uidFilter ? r.uid === uidFilter : true) && (unameFilter ? r.username_lower === unameFilter : true)
          )
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(matches.slice(0, 1)))
          return
        }
        res.writeHead(404)
        res.end()
      })
    })
    await new Promise<void>((resolve) => mockBackend.listen(0, '127.0.0.1', () => resolve()))
    const port = (mockBackend.address() as { port: number }).port
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-cred-test-'))
    const legacyFile = path.join(tmpDir, 'username-credentials.json')

    // Seed legacy unversioned scrypt account
    const legacySalt = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'
    const legacyHash = crypto.scryptSync('LegacyPass!9', legacySalt, 64).toString('hex')
    const legacyRecord: CredentialRecord = {
      uid: 'uid_legacy',
      username: 'LegacyTraveler',
      usernameLower: 'legacytraveler',
      email: 'legacy@example.com',
      salt: legacySalt,
      passwordHash: legacyHash,
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    fs.writeFileSync(legacyFile, JSON.stringify([legacyRecord]), 'utf8')

    let authServer: http.Server | null = null
    try {
      const storeA = new RedisRestCredentialStore(`http://127.0.0.1:${port}`, 'tok')
      const storeB = new RedisRestCredentialStore(`http://127.0.0.1:${port}`, 'tok')

      // Non-destructive migration from file store -> Redis store
      const mig1 = await migrateFileCredentialsToStore(storeA, legacyFile)
      assert.deepEqual(mig1, { migrated: 1, skippedExisting: 0, totalSource: 1 })
      const mig2 = await migrateFileCredentialsToStore(storeA, legacyFile)
      assert.deepEqual(mig2, { migrated: 0, skippedExisting: 1, totalSource: 1 })

      // Postgres REST adapter smoke test
      const pgStore = new PostgresRestCredentialStore(`http://127.0.0.1:${port}`, 'svc-key')
      const pgMig = await migrateFileCredentialsToStore(pgStore, legacyFile)
      assert.equal(pgMig.migrated, 1)
      assert.equal((await pgStore.getByUsernameLower('legacytraveler'))?.uid, 'uid_legacy')

      // Mount router backed by instance B to confirm cross-instance read & transparent re-hash
      const authApp = express()
      authApp.use(express.json())
      authApp.use('/api/auth', createCredentialsAuthRouter({ store: storeB }))
      authServer = http.createServer(authApp)
      await new Promise<void>((resolve) => authServer!.listen(0, '127.0.0.1', () => resolve()))
      const authPort = (authServer.address() as { port: number }).port
      const authUrl = `http://127.0.0.1:${authPort}/api/auth`

      // Account enumeration: unknown user vs wrong password return identical status & message
      const unknownRes = await fetch(`${authUrl}/login-with-username`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'nonexistent_user', password: 'WrongPassword1' }),
      })
      const wrongPwRes = await fetch(`${authUrl}/login-with-username`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'LegacyTraveler', password: 'WrongPassword1' }),
      })
      assert.equal(unknownRes.status, 401)
      assert.equal(wrongPwRes.status, 401)
      assert.deepEqual(await unknownRes.json(), await wrongPwRes.json())

      // Successful login with legacy hash succeeds AND transparently upgrades stored hash to versioned format
      const okRes = await fetch(`${authUrl}/login-with-username`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'LegacyTraveler', password: 'LegacyPass!9' }),
      })
      assert.equal(okRes.status, 200)
      const okBody = (await okRes.json()) as { ok: boolean; email: string }
      assert.equal(okBody.email, 'legacy@example.com')

      // Allow async fire-and-forget re-hash to complete
      await new Promise((r) => setTimeout(r, 150))
      const upgraded = await storeA.getByUid('uid_legacy')
      assert.ok(upgraded?.passwordHash.startsWith('scrypt$N=16384,r=8,p=1$'))

      // Brute-force lockout returns HTTP 429 after repeated failures
      process.env.RATE_LIMIT_AUTH_FAIL_USER = '3'
      let hit429 = false
      for (let i = 0; i < 6; i++) {
        const res = await fetch(`${authUrl}/login-with-username`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'LegacyTraveler', password: `bad-${i}` }),
        })
        if (res.status === 429) {
          hit429 = true
          break
        }
      }
      assert.equal(hit429, true)
      delete process.env.RATE_LIMIT_AUTH_FAIL_USER

      // Confirm legacy file remains untouched (non-destructive)
      const stillOnDisk = await new FileCredentialStore(legacyFile).listAll()
      assert.equal(stillOnDisk.length, 1)
    } finally {
      if (authServer) {
        ;(authServer as any).closeAllConnections?.()
        await new Promise<void>((resolve) => authServer!.close(() => resolve()))
      }
      ;(mockBackend as any).closeAllConnections?.()
      await new Promise<void>((resolve) => mockBackend.close(() => resolve()))
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('14. verifies Phase 2.1 firestore.rules invariants for blocks, reports, calls, stories, and likes', () => {
    const rules = fs.readFileSync('firestore.rules', 'utf8')
    assert.ok(rules.includes('match /blocked/{blockedUid}'))
    assert.ok(rules.includes('match /blockEdges/{edgeId}'))
    assert.ok(rules.includes('match /reports/{reportId}'))
    assert.ok(rules.includes('allow read, update, delete: if false;'))
    assert.ok(rules.includes('isNotBlockedBetween(incoming().p1Uid, incoming().p2Uid)'))
    assert.ok(rules.includes('isNotBlockedBetween(incoming().callerUid, incoming().calleeUid)'))
    assert.ok(rules.includes('isValidCallTransition('))
    assert.ok(rules.includes("!('answerSdp' in incoming())"))
    assert.ok(rules.includes('incoming().callerName == existing().callerName'))
    assert.ok(rules.includes('exists(/databases/$(database)/documents/chats/$(incoming().chatId))'))
    assert.ok(rules.includes('&& resource != null'))
  })

  it('15. evaluates production readiness honestly, detects missing Postgres migration, and never leaks secrets', async () => {
    const prodMemoryFile = await evaluateProductionReadiness({
      productionMode: true,
      rateLimitKind: 'memory',
      credentialKind: 'file',
      geminiConfigured: false,
      env: { GEMINI_API_KEY: 'SUPER_SECRET_KEY_VALUE' },
    })
    assert.equal(prodMemoryFile.ready, false)
    assert.equal(prodMemoryFile.status, 'not_ready')
    assert.equal(prodMemoryFile.blockers.length, 3)
    assert.ok(!JSON.stringify(prodMemoryFile).includes('SUPER_SECRET_KEY_VALUE'))

    let migrationExists = false
    let redisMode: 'ok' | 'command_error' | 'read_only' | 'non_json' | 'timeout' = 'ok'
    const kv = new Map<string, string>()
    const probeServer = http.createServer((req, res) => {
      let body = ''
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => {
        if (req.url === '/pipeline') {
          if (redisMode === 'timeout') {
            setTimeout(() => {
              res.writeHead(200, { 'Content-Type': 'application/json' })
              res.end('[]')
            }, 600)
            return
          }
          if (redisMode === 'non_json') {
            res.writeHead(200, { 'Content-Type': 'text/plain' })
            res.end('SECRET_UPSTREAM_BODY_NOT_JSON')
            return
          }
          const cmds = JSON.parse(body || '[]') as Array<Array<string>>
          if (redisMode === 'command_error') {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(
              JSON.stringify(
                cmds.map(() => ({ error: 'ERR NOAUTH SECRET_UPSTREAM_ERR' }))
              )
            )
            return
          }
          const out = cmds.map((cmd) => {
            const op = cmd[0]
            if (op === 'PING') return { result: 'PONG' }
            if (redisMode === 'read_only' && (op === 'SET' || op === 'INCR' || op === 'DEL')) {
              return { error: 'NOPERM read-only token SECRET_ACL' }
            }
            if (op === 'SET') {
              kv.set(cmd[1], cmd[2])
              return { result: 'OK' }
            }
            if (op === 'INCR') {
              const next = Number(kv.get(cmd[1]) || '0') + 1
              kv.set(cmd[1], String(next))
              return { result: next }
            }
            if (op === 'GET') {
              return { result: kv.has(cmd[1]) ? kv.get(cmd[1]) : null }
            }
            if (op === 'DEL') {
              return { result: kv.delete(cmd[1]) ? 1 : 0 }
            }
            return { error: 'ERR UNKNOWN' }
          })
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(out))
          return
        }
        if (
          req.url?.startsWith('/rest/v1/username_credentials') ||
          req.url?.startsWith('/rest/v1/moderation_')
        ) {
          if (migrationExists) {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end('[]')
          } else {
            res.writeHead(404)
            res.end()
          }
          return
        }
        res.writeHead(404)
        res.end()
      })
    })
    await new Promise<void>((resolve) => probeServer.listen(0, '127.0.0.1', () => resolve()))
    const port = (probeServer.address() as { port: number }).port
    const base = `http://127.0.0.1:${port}`
    try {
      const env = {
        RATE_LIMIT_REDIS_URL: base,
        RATE_LIMIT_REDIS_TOKEN: 'SECRET_REDIS_TOK',
        CREDENTIALS_STORE_URL: base,
        CREDENTIALS_SERVICE_KEY: 'SECRET_PG_KEY',
      }
      const missingMig = await evaluateProductionReadiness({
        productionMode: true,
        probeExternal: true,
        rateLimitKind: 'redis-rest',
        credentialKind: 'postgres-rest',
        geminiConfigured: true,
        env,
      })
      assert.equal(missingMig.ready, false)
      assert.equal(missingMig.checks.credentialStore.migrationApplied, false)
      assert.ok(!JSON.stringify(missingMig).includes('SECRET_REDIS_TOK'))
      assert.ok(!JSON.stringify(missingMig).includes('SECRET_PG_KEY'))

      migrationExists = true
      const allReady = await evaluateProductionReadiness({
        productionMode: true,
        probeExternal: true,
        rateLimitKind: 'redis-rest',
        credentialKind: 'postgres-rest',
        geminiConfigured: true,
        env,
      })
      assert.equal(allReady.ready, true)
      assert.equal(allReady.status, 'ready')
      assert.equal(allReady.checks.credentialStore.migrationApplied, true)

      const redisEnv = {
        RATE_LIMIT_REDIS_URL: base,
        RATE_LIMIT_REDIS_TOKEN: 'SECRET_REDIS_TOK',
        CREDENTIALS_REDIS_URL: base,
        CREDENTIALS_REDIS_TOKEN: 'SECRET_CRED_TOK',
      }
      const redisCredReady = await evaluateProductionReadiness({
        productionMode: true,
        probeExternal: true,
        rateLimitKind: 'redis-rest',
        credentialKind: 'redis-rest',
        geminiConfigured: true,
        env: redisEnv,
      })
      assert.equal(redisCredReady.ready, true)
      assert.equal(redisCredReady.checks.credentialStore.backend, 'redis-rest')
      assert.ok(!JSON.stringify(redisCredReady).includes('SECRET_CRED_TOK'))
      assert.ok(!JSON.stringify(redisCredReady).includes(base))

      // Command-level error with HTTP 200 MUST FAIL without leaking upstream body
      redisMode = 'command_error'
      const cmdErr = await evaluateProductionReadiness({
        productionMode: true,
        probeExternal: true,
        rateLimitKind: 'redis-rest',
        credentialKind: 'redis-rest',
        geminiConfigured: true,
        env: redisEnv,
      })
      assert.equal(cmdErr.ready, false)
      assert.equal(cmdErr.checks.rateLimitStore.status, 'error')
      assert.equal(cmdErr.checks.credentialStore.status, 'error')
      assert.ok(!JSON.stringify(cmdErr).includes('SECRET_UPSTREAM_ERR'))

      // PING works but SET/GET/DEL denied -> MUST FAIL both stores in prod, warn in dev
      redisMode = 'read_only'
      const readOnlyProd = await evaluateProductionReadiness({
        productionMode: true,
        probeExternal: true,
        rateLimitKind: 'redis-rest',
        credentialKind: 'redis-rest',
        geminiConfigured: true,
        env: redisEnv,
      })
      assert.equal(readOnlyProd.ready, false)
      assert.equal(readOnlyProd.checks.credentialStore.ready, false)
      assert.ok(!JSON.stringify(readOnlyProd).includes('SECRET_ACL'))

      const readOnlyDev = await evaluateProductionReadiness({
        productionMode: false,
        probeExternal: true,
        rateLimitKind: 'redis-rest',
        credentialKind: 'redis-rest',
        geminiConfigured: true,
        env: redisEnv,
      })
      assert.equal(readOnlyDev.ready, true)
      assert.equal(readOnlyDev.status, 'degraded')

      // Non-JSON response MUST FAIL
      redisMode = 'non_json'
      const badJson = await evaluateProductionReadiness({
        productionMode: true,
        probeExternal: true,
        rateLimitKind: 'redis-rest',
        credentialKind: 'redis-rest',
        geminiConfigured: true,
        env: redisEnv,
      })
      assert.equal(badJson.ready, false)
      assert.ok(!JSON.stringify(badJson).includes('SECRET_UPSTREAM_BODY_NOT_JSON'))

      // Bounded timeout MUST FAIL cleanly
      redisMode = 'timeout'
      const timedOut = await evaluateProductionReadiness({
        productionMode: true,
        probeExternal: true,
        probeTimeoutMs: 250,
        rateLimitKind: 'redis-rest',
        credentialKind: 'redis-rest',
        geminiConfigured: true,
        env: redisEnv,
      })
      assert.equal(timedOut.ready, false)
      assert.match(timedOut.checks.rateLimitStore.detail, /timed out/i)
    } finally {
      ;(probeServer as any).closeAllConnections?.()
      await new Promise<void>((resolve) => probeServer.close(() => resolve()))
    }
  })

  it('16. restricts liker-list enumeration and cross-user like receipt probing in firestore.rules', () => {
    const rules = fs.readFileSync('firestore.rules', 'utf8')
    const itemLikesMatch = rules.match(/match \/likes\/\{likeUid\}\s*\{([\s\S]{0,280})allow create:/)
    assert.ok(itemLikesMatch, 'Could not find item likes block')
    assert.ok(itemLikesMatch[1].includes('likeUid == request.auth.uid'))
    assert.ok(itemLikesMatch[1].includes('allow list: if false;'))
    assert.ok(!itemLikesMatch[1].includes('canReadSharedFeedDoc'))

    const allListFalse = rules.match(/match \/likes\/\{likeUid\}\s*\{[\s\S]{0,260}allow list: if false;/g)
    assert.equal(allListFalse?.length, 2, 'Both post and comment likes must disable allow list')
  })

  it('17. enforces full call signaling transition matrix (90 event×status×actor cells) and live /ws/chat checks', async () => {
    const events: CallSignalingEventType[] = [
      'call:offer',
      'call:answer',
      'call:reject',
      'call:busy',
      'call:ice',
      'call:hangup',
    ]
    const statuses: CallSessionStatus[] = ['ringing', 'active', 'ended', 'declined', 'missed']
    const actors = [
      { name: 'caller', uid: 'uid_caller' },
      { name: 'callee', uid: 'uid_callee' },
      { name: 'outsider', uid: 'uid_eve' },
    ] as const

    const expectedAllowed = (ev: CallSignalingEventType, st: CallSessionStatus, actor: string) => {
      if (actor === 'outsider') return false
      if (st === 'ended' || st === 'declined' || st === 'missed') return false
      if (ev === 'call:offer') return actor === 'caller' && st === 'ringing'
      if (ev === 'call:answer' || ev === 'call:reject' || ev === 'call:busy') {
        return actor === 'callee' && st === 'ringing'
      }
      // call:ice and call:hangup
      return st === 'ringing' || st === 'active'
    }

    let checkedCells = 0
    for (const ev of events) {
      for (const st of statuses) {
        for (const actor of actors) {
          const res = evaluateCallSignalingPermission({
            eventType: ev,
            callStatus: st,
            senderUid: actor.uid,
            callerUid: 'uid_caller',
            calleeUid: 'uid_callee',
          })
          const expected = expectedAllowed(ev, st, actor.name)
          assert.equal(
            res.allowed,
            expected,
            `Matrix mismatch for event=${ev} status=${st} actor=${actor.name}: got ${res.allowed} (${res.code})`
          )
          if (!expected) {
            if (actor.name === 'outsider') assert.equal(res.code, 'FORBIDDEN')
            else if (st === 'ended' || st === 'declined' || st === 'missed') {
              assert.equal(res.code, 'INVALID_STATE')
            }
          }
          checkedCells++
        }
      }
    }
    assert.equal(checkedCells, 90)

    // Verify invalid status string is denied
    const badState = evaluateCallSignalingPermission({
      eventType: 'call:ice',
      callStatus: 'unknown_state',
      senderUid: 'uid_caller',
      callerUid: 'uid_caller',
      calleeUid: 'uid_callee',
    })
    assert.equal(badState.allowed, false)
    assert.equal(badState.code, 'INVALID_STATE')

    // End-to-end /ws/chat verification that signaling server passes eventType & emits INVALID_STATE / FORBIDDEN
    let currentStatus: CallSessionStatus = 'ringing'
    setTestSignalingAuthzProvider({
      verifyChatMembership: async () => ({ allowed: true }),
      verifyCallParticipation: async ({ eventType, senderUid }) =>
        evaluateCallSignalingPermission({
          eventType: eventType || 'call:ice',
          callStatus: currentStatus,
          senderUid,
          callerUid: 'uid_caller',
          calleeUid: 'uid_callee',
        }),
    })
    setTestTokenVerifier(async (tok) => {
      if (tok === 'tok_caller') {
        return {
          uid: 'uid_caller',
          email: 'caller@example.com',
          emailVerified: true,
          signInProvider: 'google.com',
          isAnonymous: false,
          isVerifiedAccount: true,
          expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
          idToken: tok,
        }
      }
      throw new Error('bad token')
    })

    const wsServer = http.createServer()
    attachWebSocketUpgradeBridge(wsServer, async () => {})
    await new Promise<void>((resolve) => wsServer.listen(0, '127.0.0.1', () => resolve()))
    const port = (wsServer.address() as { port: number }).port

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`)
    const received: any[] = []
    try {
      await new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve())
        ws.once('error', reject)
      })
      ws.on('message', (data) => received.push(JSON.parse(data.toString())))
      const waitForMsg = (predicate: (m: any) => boolean) =>
        new Promise<any>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('WS message timeout')), 2000)
          const check = () => {
            const idx = received.findIndex(predicate)
            if (idx >= 0) {
              clearTimeout(timer)
              resolve(received.splice(idx, 1)[0])
              return
            }
            setTimeout(check, 10)
          }
          check()
        })

      ws.send(JSON.stringify({ type: 'auth', idToken: 'tok_caller' }))
      assert.equal((await waitForMsg((m) => m.type === 'auth:ok')).uid, 'uid_caller')

      // Caller cannot send call:answer while ringing -> FORBIDDEN
      ws.send(
        JSON.stringify({
          type: 'call:answer',
          targetUid: 'uid_callee',
          callId: 'call_mx_1',
          chatId: 'chat_mx_1',
          sdp: 'v=0',
        })
      )
      const err1 = await waitForMsg((m) => m.type === 'signal:error' && m.eventType === 'call:answer')
      assert.equal(err1.code, 'FORBIDDEN')

      // Terminal call rejects call:ice -> INVALID_STATE
      currentStatus = 'ended'
      ws.send(
        JSON.stringify({
          type: 'call:ice',
          targetUid: 'uid_callee',
          callId: 'call_mx_1',
          chatId: 'chat_mx_1',
          candidate: 'candidate:1',
        })
      )
      const err2 = await waitForMsg((m) => m.type === 'signal:error' && m.eventType === 'call:ice')
      assert.equal(err2.code, 'INVALID_STATE')

      // Repeated call:answer when answerSdp is already recorded -> INVALID_STATE
      const dupAns = evaluateCallSignalingPermission({
        eventType: 'call:answer',
        callStatus: 'ringing',
        senderUid: 'uid_callee',
        callerUid: 'uid_caller',
        calleeUid: 'uid_callee',
        hasAnswerSdp: true,
      })
      assert.equal(dupAns.allowed, false)
      assert.equal(dupAns.code, 'INVALID_STATE')

      // SDP validation helper rejects malformed/oversized and accepts valid audio/video SDPs
      assert.equal(isValidWebRtcSdp(''), false)
      assert.equal(isValidWebRtcSdp('not-sdp'), false)
      assert.equal(
        isValidWebRtcSdp('v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'),
        true
      )
      assert.equal(
        isValidWebRtcSdp(`v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=${'x'.repeat(24050)}\r\n`),
        false
      )
    } finally {
      ws.close()
      setTestSignalingAuthzProvider(null)
      setTestTokenVerifier(null)
      ;(wsServer as any).closeAllConnections?.()
      await new Promise<void>((resolve) => wsServer.close(() => resolve()))
    }
  })

  it('18. server-side call cleanup deletes only stale terminal calls and never logs SDP or sensitive info', async () => {
    const now = Date.now()
    const deleted: string[] = []
    const logs: string[] = []
    const records = [
      { id: 'c_ring', status: 'ringing', updatedAtMs: now - 48 * 3600_000, offerSdp: 'SECRET_OFFER_SDP' },
      { id: 'c_active', status: 'active', updatedAtMs: now - 48 * 3600_000, answerSdp: 'SECRET_ANSWER_SDP' },
      { id: 'c_recent_end', status: 'ended', updatedAtMs: now - 60_000, offerSdp: 'SECRET_RECENT' },
      { id: 'c_stale_end', status: 'ended', updatedAtMs: now - 48 * 3600_000, answerSdp: 'SECRET_STALE_END' },
      { id: 'c_stale_decline', status: 'declined', updatedAtMs: now - 48 * 3600_000 },
      { id: 'c_stale_miss', status: 'missed', updatedAtMs: now - 48 * 3600_000 },
    ]
    const summary = await cleanupTerminalCallDocuments(
      {
        listCandidateCalls: async () => records,
        deleteCallById: async (id) => {
          deleted.push(id)
        },
      },
      {
        nowMs: now,
        logger: (entry) => logs.push(JSON.stringify(entry)),
      }
    )

    assert.deepEqual(deleted, ['c_stale_end', 'c_stale_decline', 'c_stale_miss'])
    assert.equal(summary.deleted, 3)
    assert.equal(summary.skippedActiveOrRinging, 2)
    assert.equal(summary.skippedRetention, 1)
    const combinedLogs = logs.join('\n') + JSON.stringify(summary)
    assert.ok(!combinedLogs.includes('SECRET_OFFER_SDP'))
    assert.ok(!combinedLogs.includes('SECRET_ANSWER_SDP'))
    assert.ok(!combinedLogs.includes('SECRET_RECENT'))
    assert.ok(!combinedLogs.includes('SECRET_STALE_END'))
  })

  it('19. protects readiness diagnostics with constant-time token verification and minimal public summaries', async () => {
    assert.equal(
      isAuthorizedReadinessRequest({
        authorizationHeader: 'Bearer correct-ops-token',
        expectedToken: 'correct-ops-token',
      }),
      true
    )
    assert.equal(
      isAuthorizedReadinessRequest({
        tokenHeader: 'correct-ops-token',
        expectedToken: 'correct-ops-token',
      }),
      true
    )
    assert.equal(
      isAuthorizedReadinessRequest({
        authorizationHeader: 'Bearer wrong-token',
        expectedToken: 'correct-ops-token',
      }),
      false
    )
    assert.equal(
      isAuthorizedReadinessRequest({
        authorizationHeader: 'Bearer anything',
        expectedToken: '',
      }),
      false
    )

    const report = await evaluateProductionReadiness({
      productionMode: true,
      rateLimitKind: 'memory',
      credentialKind: 'file',
      geminiConfigured: false,
      env: {},
    })
    const summary = toPublicReadinessSummary(report)
    assert.deepEqual(Object.keys(summary).sort(), ['productionMode', 'ready', 'status'])
    assert.equal(summary.ready, false)
    assert.equal(summary.status, 'not_ready')
  })

  it('20. Phase 3.1: valid reports for all 5 target types & 10 categories keep evidence privacy-safe', async () => {
    const store = new InMemoryModerationReportStore()
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-rpt-20-'))
    const outbox = new FileReportOutboxStore(path.join(tmpDir, 'outbox.json'))
    const verifier: ReportTargetVerifier = {
      verifyTarget: async ({ targetType, targetId, parentContextId }) => {
        if (targetType === 'message' && parentContextId === 'chat_denied') {
          return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS', message: 'Not a participant.' }
        }
        if (targetId === 'missing_id') {
          return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND', message: 'Not found.' }
        }
        return { exists: true, authorized: true }
      },
    }

    const tokens: Record<string, VerifiedAuthUser> = {
      tok_alice: {
        uid: 'alice',
        email: 'alice@example.com',
        emailVerified: true,
        phoneNumber: '',
        signInProvider: 'password',
        isAnonymous: false,
        isVerifiedAccount: true,
        expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
        issuedAtSec: Math.floor(Date.now() / 1000),
        idToken: 'tok_alice',
      },
    }
    setTestTokenVerifier(async (tok) => {
      if (tokens[tok]) return tokens[tok]
      throw new Error('Invalid token')
    })

    const app = express()
    app.use(express.json({ limit: '1mb' }))
    app.use('/api', createReportingRouter({ store, outbox, targetVerifier: verifier, adminToken: 'ops-secret' }))
    const srv = http.createServer(app)
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
    const port = (srv.address() as any).port
    const baseUrl = `http://127.0.0.1:${port}`

    const origInfo = console.info
    const logs: string[] = []
    console.info = (...args: any[]) => logs.push(args.map(String).join(' '))

    try {
      assert.equal(REPORT_CATEGORY_LIST.length, 10)
      assert.equal(classifyReportSeverity('threats_violence'), 'critical')
      assert.equal(classifyReportSeverity('spam'), 'low')
      assert.equal(buildEvidenceRef({ targetType: 'message', targetId: 'm1', targetUid: 'bob', parentContextId: 'chat_ab' }), 'chat:chat_ab/msg:m1')

      const cases = [
        { targetType: 'user', targetId: 'bob', targetUid: 'bob', reason: 'impersonation', details: 'Fake profile' },
        { targetType: 'post', targetId: 'post_1', targetUid: 'bob', reason: 'dangerous_travel_info', details: 'False closure claim' },
        { targetType: 'reel', targetId: 'reel_1', targetUid: 'bob', reason: 'sexual_inappropriate', details: 'Unsafe video' },
        { targetType: 'comment', targetId: 'cmt_1', targetUid: 'bob', parentContextId: 'post_1', reason: 'hate_discrimination', details: 'Slur' },
        { targetType: 'message', targetId: 'msg_1', targetUid: 'bob', parentContextId: 'chat_ab', reason: 'threats_violence', details: 'SECRET_PRIVATE_DETAILS_DO_NOT_LOG' },
      ]

      for (const payload of cases) {
        const res = await fetch(`${baseUrl}/api/reports`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_alice' },
          body: JSON.stringify(payload),
        })
        assert.equal(res.status, 201)
        const json = (await res.json()) as any
        assert.equal(json.ok, true)
        assert.equal(json.status, 'pending')
        assert.match(json.caseRef, /^CASE-[0-9]{8}-[A-Z0-9]{8}$/)
        assert.equal(json.ingestionStatus, 'ingested')

        const saved = await store.getReportById(json.reportId)
        assert.ok(saved)
        assert.equal(saved.reporterUid, 'alice')
        assert.equal(saved.reviewStatus, 'pending')
        assert.ok(!saved.evidenceRef.includes('SECRET_PRIVATE_DETAILS_DO_NOT_LOG'))
      }

      // Privacy-safe logs must never expose explanation text or tokens
      const logBlob = logs.join('\n')
      assert.ok(!logBlob.includes('SECRET_PRIVATE_DETAILS_DO_NOT_LOG'))
      assert.ok(!logBlob.includes('tok_alice'))
    } finally {
      console.info = origInfo
      setTestTokenVerifier(null)
      srv.close()
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('21. Phase 3.1: rejects unauth, forged reporterUid, self-report, invalid target, non-participant message, invalid category, and oversized payloads', async () => {
    const store = new InMemoryModerationReportStore()
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-rpt-21-'))
    const outbox = new FileReportOutboxStore(path.join(tmpDir, 'outbox.json'))
    const verifier: ReportTargetVerifier = {
      verifyTarget: async ({ targetType, targetId, parentContextId }) => {
        if (targetType === 'message' && parentContextId === 'chat_other') {
          return { exists: false, authorized: false, code: 'FORBIDDEN_TARGET_ACCESS', message: 'Not a participant.' }
        }
        if (targetId === 'nonexistent') {
          return { exists: false, authorized: false, code: 'TARGET_NOT_FOUND', message: 'Not found.' }
        }
        return { exists: true, authorized: true }
      },
    }
    setTestTokenVerifier(async (tok) => {
      if (tok === 'tok_alice') {
        return {
          uid: 'alice',
          email: 'alice@example.com',
          emailVerified: true,
          phoneNumber: '',
          signInProvider: 'password',
          isAnonymous: false,
          isVerifiedAccount: true,
          expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
          issuedAtSec: Math.floor(Date.now() / 1000),
          idToken: tok,
        }
      }
      throw new Error('bad token')
    })

    const app = express()
    app.use(express.json({ limit: '1mb' }))
    app.use('/api', createReportingRouter({ store, outbox, targetVerifier: verifier, adminToken: 'ops-secret' }))
    const srv = http.createServer(app)
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}`

    const post = (body: unknown, auth?: string) =>
      fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(auth ? { Authorization: auth } : {}),
        },
        body: JSON.stringify(body),
      })

    try {
      // Unauthenticated -> 401
      assert.equal((await post({ targetType: 'user', targetId: 'bob', targetUid: 'bob', reason: 'spam' })).status, 401)
      // Forged reporterUid -> 403
      assert.equal((await post({ reporterUid: 'eve', targetType: 'user', targetId: 'bob', targetUid: 'bob', reason: 'spam' }, 'Bearer tok_alice')).status, 403)
      // Self-report -> 400
      assert.equal((await post({ targetType: 'user', targetId: 'alice', targetUid: 'alice', reason: 'spam' }, 'Bearer tok_alice')).status, 400)
      // Invalid category -> 400
      assert.equal((await post({ targetType: 'user', targetId: 'bob', targetUid: 'bob', reason: 'invalid_cat' }, 'Bearer tok_alice')).status, 400)
      // Nonexistent target -> 404
      assert.equal((await post({ targetType: 'post', targetId: 'nonexistent', targetUid: 'bob', reason: 'spam' }, 'Bearer tok_alice')).status, 404)
      // Non-participant message report -> 403
      assert.equal((await post({ targetType: 'message', targetId: 'm1', targetUid: 'bob', parentContextId: 'chat_other', reason: 'harassment' }, 'Bearer tok_alice')).status, 403)
      // Oversized details -> 400
      assert.equal((await post({ targetType: 'user', targetId: 'bob', targetUid: 'bob', reason: 'other', details: 'a'.repeat(1001) }, 'Bearer tok_alice')).status, 400)
      // Oversized body (>4096 bytes) -> 413
      assert.equal((await post({ targetType: 'user', targetId: 'bob', targetUid: 'bob', reason: 'other', extra: 'x'.repeat(5000) }, 'Bearer tok_alice')).status, 413)
    } finally {
      setTestTokenVerifier(null)
      srv.close()
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('22. Phase 3.1: detects duplicates idempotently, flags suspicious repeat reporters without auto-punishing target, and enforces rate limits', async () => {
    setRateLimitStore(new InMemoryRateLimitStore())
    const store = new InMemoryModerationReportStore()
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-rpt-22-'))
    const outbox = new FileReportOutboxStore(path.join(tmpDir, 'outbox.json'))
    const verifier: ReportTargetVerifier = { verifyTarget: async () => ({ exists: true, authorized: true }) }
    setTestTokenVerifier(async (tok) => ({
      uid: tok === 'tok_flood' ? 'flooder' : 'alice',
      email: 'u@example.com',
      emailVerified: true,
      phoneNumber: '',
      signInProvider: 'password',
      isAnonymous: false,
      isVerifiedAccount: true,
      expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
      issuedAtSec: Math.floor(Date.now() / 1000),
      idToken: tok,
    }))

    const prevHourLimit = process.env.RATE_LIMIT_REPORTS_PER_HOUR
    process.env.RATE_LIMIT_REPORTS_PER_HOUR = '6'

    const app = express()
    app.use(express.json({ limit: '1mb' }))
    app.use('/api', createReportingRouter({ store, outbox, targetVerifier: verifier, adminToken: 'ops-secret' }))
    const srv = http.createServer(app)
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}`

    const post = (body: unknown, tok = 'tok_alice') =>
      fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
        body: JSON.stringify(body),
      })

    try {
      // Duplicate submission returns same reportId/caseRef idempotently
      const r1 = (await (await post({ targetType: 'post', targetId: 'p1', targetUid: 'bob', reason: 'spam' })).json()) as any
      const r2 = (await (await post({ targetType: 'post', targetId: 'p1', targetUid: 'bob', reason: 'spam' })).json()) as any
      assert.equal(r1.duplicate, false)
      assert.equal(r2.duplicate, true)
      assert.equal(r2.reportId, r1.reportId)
      assert.equal(r2.caseRef, r1.caseRef)

      // Repeated different-category reports against same target flag suspicious_flag without punishing target
      await post({ targetType: 'post', targetId: 'p2', targetUid: 'bob', reason: 'harassment' })
      await post({ targetType: 'post', targetId: 'p3', targetUid: 'bob', reason: 'impersonation' })
      const r4 = (await (await post({ targetType: 'post', targetId: 'p4', targetUid: 'bob', reason: 'other' })).json()) as any
      const flagged = await store.getReportById(r4.reportId)
      assert.ok(flagged)
      assert.equal(flagged.suspiciousFlag, true)
      assert.equal(flagged.suspiciousReason, 'repeated_same_target')
      const audits = await store.listAuditForReport(r4.reportId)
      assert.ok(audits.some((a) => a.action === 'flagged_suspicious'))
      assert.ok(!audits.some((a) => a.action === 'suspended_user'))

      // Rate limit enforced (RATE_LIMIT_REPORTS_PER_HOUR = 6)
      let hit429 = false
      for (let i = 0; i < 8; i++) {
        const resp = await post({ targetType: 'post', targetId: `fp_${i}`, targetUid: `target_${i}`, reason: 'spam' }, 'tok_flood')
        if (resp.status === 429) {
          hit429 = true
          break
        }
      }
      assert.equal(hit429, true)
    } finally {
      if (prevHourLimit === undefined) delete process.env.RATE_LIMIT_REPORTS_PER_HOUR
      else process.env.RATE_LIMIT_REPORTS_PER_HOUR = prevHourLimit
      setRateLimitStore(new InMemoryRateLimitStore())
      setTestTokenVerifier(null)
      srv.close()
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('23. Phase 3.1: locks down moderation queue, records immutable audit entries, and verifies migration schema invariants', async () => {
    const store = new InMemoryModerationReportStore()
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-rpt-23-'))
    const outbox = new FileReportOutboxStore(path.join(tmpDir, 'outbox.json'))
    const verifier: ReportTargetVerifier = { verifyTarget: async () => ({ exists: true, authorized: true }) }
    setTestTokenVerifier(async () => ({
      uid: 'alice',
      email: 'alice@example.com',
      emailVerified: true,
      phoneNumber: '',
      signInProvider: 'password',
      isAnonymous: false,
      isVerifiedAccount: true,
      expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
      issuedAtSec: Math.floor(Date.now() / 1000),
      idToken: 'tok_alice',
    }))

    const app = express()
    app.use(express.json({ limit: '1mb' }))
    app.use('/api', createReportingRouter({ store, outbox, targetVerifier: verifier, adminToken: 'ops-secret' }))
    const srv = http.createServer(app)
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}`

    try {
      const submitRes = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_alice' },
        body: JSON.stringify({ targetType: 'user', targetId: 'bob', targetUid: 'bob', reason: 'scam_fraud' }),
      })
      const submitted = (await submitRes.json()) as any
      assert.equal(submitRes.status, 201)

      // Ordinary users blocked from reading/editing/deleting reports and accessing admin queue
      assert.equal((await fetch(`${baseUrl}/api/reports`, { headers: { Authorization: 'Bearer tok_alice' } })).status, 403)
      assert.equal((await fetch(`${baseUrl}/api/reports/${submitted.reportId}`, { headers: { Authorization: 'Bearer tok_alice' } })).status, 403)
      assert.equal((await fetch(`${baseUrl}/api/reports/${submitted.reportId}`, { method: 'PATCH', headers: { Authorization: 'Bearer tok_alice' } })).status, 403)
      assert.equal((await fetch(`${baseUrl}/api/reports/${submitted.reportId}`, { method: 'DELETE', headers: { Authorization: 'Bearer tok_alice' } })).status, 403)
      assert.equal((await fetch(`${baseUrl}/api/admin/reports`, { headers: { Authorization: 'Bearer tok_alice' } })).status, 403)

      // Ops token CAN list queue and record moderation decision creating immutable audit row
      const queueRes = await fetch(`${baseUrl}/api/admin/reports`, { headers: { Authorization: 'Bearer ops-secret' } })
      assert.equal(queueRes.status, 200)
      const queueJson = (await queueRes.json()) as any
      assert.equal(queueJson.reports.length, 1)

      const decRes = await fetch(`${baseUrl}/api/admin/reports/${submitted.reportId}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ops-secret' },
        body: JSON.stringify({ status: 'in_review', action: 'triaged', actorUid: 'mod_1', notes: 'Investigating' }),
      })
      assert.equal(decRes.status, 200)
      const auditTrail = await store.listAuditForReport(submitted.reportId)
      assert.equal(auditTrail.length, 2)
      assert.equal(auditTrail[1].action, 'triaged')
      assert.equal(auditTrail[1].previousStatus, 'pending')
      assert.equal(auditTrail[1].newStatus, 'in_review')
      assert.ok(Object.isFrozen(auditTrail[1]))

      // Verify additive SQL migration preserves RLS, revokes, outbox, and Phase 3.1 constraints
      const baseMigration = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261221_moderation_reports_audit.sql'), 'utf8')
      const phase31Migration = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261223_phase31_reporting_outbox.sql'), 'utf8')
      assert.ok(baseMigration.includes('prevent_moderation_audit_mutation'))
      assert.ok(baseMigration.includes('trg_moderation_audit_immutable'))
      for (const cat of REPORT_CATEGORY_LIST) {
        assert.ok(phase31Migration.includes(`'${cat.id}'`), `Migration missing category ${cat.id}`)
      }
      assert.ok(phase31Migration.includes("'comment'"))
      assert.ok(phase31Migration.includes("'pending'"))
      assert.ok(phase31Migration.includes('moderation_report_outbox'))
      assert.ok(phase31Migration.includes('revoke all on table public.moderation_report_outbox from anon, authenticated'))
      assert.ok(phase31Migration.includes('revoke all on table public.moderation_reports from anon, authenticated'))
      assert.ok(phase31Migration.includes('revoke all on table public.moderation_audit_log from anon, authenticated'))
    } finally {
      setTestTokenVerifier(null)
      srv.close()
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('24. Phase 3.1: queues reports in durable outbox during SQL outage and reconciles idempotently on recovery', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-rpt-24-'))
    const outboxFile = path.join(tmpDir, 'outbox.json')
    const outbox = new FileReportOutboxStore(outboxFile)
    const verifier: ReportTargetVerifier = { verifyTarget: async () => ({ exists: true, authorized: true }) }
    setTestTokenVerifier(async () => ({
      uid: 'alice',
      email: 'alice@example.com',
      emailVerified: true,
      phoneNumber: '',
      signInProvider: 'password',
      isAnonymous: false,
      isVerifiedAccount: true,
      expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
      issuedAtSec: Math.floor(Date.now() / 1000),
      idToken: 'tok_alice',
    }))

    const app = express()
    app.use(express.json({ limit: '1mb' }))
    app.use(
      '/api',
      createReportingRouter({
        store: new UnconfiguredModerationReportStore(),
        outbox,
        targetVerifier: verifier,
        adminToken: 'ops-secret',
      })
    )
    const srv = http.createServer(app)
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}`

    try {
      const submitRes = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_alice' },
        body: JSON.stringify({
          targetType: 'comment',
          targetId: 'cmt_outbox',
          targetUid: 'bob',
          parentContextId: 'post_9',
          reason: 'privacy_violation',
        }),
      })
      assert.equal(submitRes.status, 202)
      const json = (await submitRes.json()) as any
      assert.equal(json.queued, true)
      assert.equal(json.ingestionStatus, 'queued_outbox')
      assert.equal(fs.existsSync(outboxFile), true)

      // Re-instantiate outbox from disk to verify durability across restart
      const reloadedOutbox = new FileReportOutboxStore(outboxFile)
      const recoveryStore = new InMemoryModerationReportStore()
      const reconciled = await reconcileReportOutbox({
        store: recoveryStore,
        outbox: reloadedOutbox,
        nowMs: Date.now() + 60_000,
      })
      assert.equal(reconciled.processed, 1)
      assert.equal(reconciled.ingested, 1)
      assert.equal(reconciled.failed, 0)
      assert.equal(reconciled.remaining, 0)

      const persisted = await recoveryStore.getReportById(json.reportId)
      assert.ok(persisted)
      assert.equal(persisted.caseRef, json.caseRef)
      assert.equal(persisted.reason, 'privacy_violation')
      assert.equal(persisted.evidenceRef, 'post:post_9/comment:cmt_outbox')
    } finally {
      setTestTokenVerifier(null)
      srv.close()
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('25. Phase 3.2: enforces verified Firebase Auth and human moderator RBAC (rejects unauth, non-mod, forged flags, and ops tokens)', async () => {
    const store = new InMemoryAdminModerationStore()
    store.seedModerator({
      uid: 'mod_viewer',
      email: 'viewer@travelmate.test',
      displayName: 'Viewer',
      role: 'viewer',
      status: 'active',
      addedByUid: 'bootstrap',
      createdAtIso: '2026-12-23T00:00:00.000Z',
      updatedAtIso: '2026-12-23T00:00:00.000Z',
    })
    store.seedModerator({
      uid: 'mod_revoked',
      email: 'revoked@travelmate.test',
      displayName: 'Revoked',
      role: 'senior_moderator',
      status: 'revoked',
      addedByUid: 'bootstrap',
      createdAtIso: '2026-12-23T00:00:00.000Z',
      updatedAtIso: '2026-12-23T00:00:00.000Z',
    })

    const users: Record<string, VerifiedAuthUser> = {
      tok_user: {
        uid: 'regular_user',
        email: 'user@example.com',
        emailVerified: true,
        phoneNumber: '',
        signInProvider: 'password',
        isAnonymous: false,
        isVerifiedAccount: true,
        expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
        issuedAtSec: Math.floor(Date.now() / 1000),
        idToken: 'tok_user',
      },
      tok_viewer: {
        uid: 'mod_viewer',
        email: 'viewer@travelmate.test',
        emailVerified: true,
        phoneNumber: '',
        signInProvider: 'google.com',
        isAnonymous: false,
        isVerifiedAccount: true,
        expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
        issuedAtSec: Math.floor(Date.now() / 1000),
        idToken: 'tok_viewer',
      },
      tok_revoked: {
        uid: 'mod_revoked',
        email: 'revoked@travelmate.test',
        emailVerified: true,
        phoneNumber: '',
        signInProvider: 'google.com',
        isAnonymous: false,
        isVerifiedAccount: true,
        expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
        issuedAtSec: Math.floor(Date.now() / 1000),
        idToken: 'tok_revoked',
      },
    }
    setTestTokenVerifier(async (tok) => {
      if (users[tok]) return users[tok]
      throw new Error('invalid token')
    })

    const app = express()
    app.use(express.json())
    app.use(
      '/api/admin/moderation',
      createAdminModerationRouter({
        store,
        bootstrapUids: new Set(['mod_revoked']), // DB revoked status MUST override env bootstrap
      })
    )
    const srv = http.createServer(app)
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}/api/admin/moderation`

    try {
      // Unauthenticated -> 401
      assert.equal((await fetch(`${baseUrl}/me`)).status, 401)
      assert.equal((await fetch(`${baseUrl}/overview`)).status, 401)
      assert.equal((await fetch(`${baseUrl}/reports`)).status, 401)

      // Machine ops token rejected on human moderator dashboard -> 401
      assert.equal(
        (await fetch(`${baseUrl}/me`, { headers: { Authorization: 'Bearer ops-secret' } })).status,
        401
      )

      // Authenticated non-moderator -> 403 even with spoofed headers/body flags
      assert.equal(
        (await fetch(`${baseUrl}/me`, { headers: { Authorization: 'Bearer tok_user' } })).status,
        403
      )
      assert.equal(
        (
          await fetch(`${baseUrl}/reports/rpt_1/actions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_user' },
            body: JSON.stringify({
              action: 'resolve',
              expectedVersion: 1,
              isAdmin: true,
              isModerator: true,
              role: 'senior_moderator',
            }),
          })
        ).status,
        403
      )

      // Revoked DB moderator denied even if present in bootstrap env
      assert.equal(
        (await fetch(`${baseUrl}/me`, { headers: { Authorization: 'Bearer tok_revoked' } })).status,
        403
      )

      // Authorized viewer can read /me and /overview, cannot mutate or read evidence
      const meRes = await fetch(`${baseUrl}/me`, { headers: { Authorization: 'Bearer tok_viewer' } })
      assert.equal(meRes.status, 200)
      const meJson = (await meRes.json()) as any
      assert.equal(meJson.role, 'viewer')
      assert.equal((await fetch(`${baseUrl}/overview`, { headers: { Authorization: 'Bearer tok_viewer' } })).status, 200)
      assert.equal(
        (await fetch(`${baseUrl}/reports/rpt_1/evidence`, { headers: { Authorization: 'Bearer tok_viewer' } })).status,
        403
      )
      assert.equal(
        (
          await fetch(`${baseUrl}/reports/rpt_1/actions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_viewer' },
            body: JSON.stringify({ action: 'start_review', expectedVersion: 1 }),
          })
        ).status,
        403
      )
    } finally {
      setTestTokenVerifier(null)
      srv.close()
    }
  })

  it('26. Phase 3.2: server-side pagination, search, filters, sorting, and real overview metrics', async () => {
    const store = new InMemoryAdminModerationStore()
    store.seedModerator({
      uid: 'mod_1',
      email: 'mod@travelmate.test',
      displayName: 'Mod One',
      role: 'moderator',
      status: 'active',
      addedByUid: 'bootstrap',
      createdAtIso: '2026-12-23T00:00:00.000Z',
      updatedAtIso: '2026-12-23T00:00:00.000Z',
    })

    const todayIso = new Date().toISOString()
    const resolvedStart = new Date(Date.now() - 4 * 3_600_000).toISOString()
    const resolvedEnd = new Date(Date.now() - 2 * 3_600_000).toISOString()

    const seedCases: AdminModerationReport[] = [
      {
        reportId: 'rpt_q1',
        caseRef: 'CASE-20261223-AAA11111',
        reporterUid: 'alice',
        targetUid: 'bob',
        targetId: 'post_101',
        reason: 'spam',
        contextType: 'post',
        contextId: 'post_101',
        evidenceRef: 'post:post_101',
        details: 'spam link',
        reviewStatus: 'pending',
        severity: 'low',
        assignedAdminUid: null,
        suspiciousFlag: false,
        suspiciousReason: null,
        duplicateOfReportId: null,
        version: 1,
        resolutionReason: null,
        resolvedAtIso: null,
        enforcementAction: null,
        createdAtIso: '2026-12-20T10:00:00.000Z',
        updatedAtIso: '2026-12-20T10:00:00.000Z',
      },
      {
        reportId: 'rpt_q2',
        caseRef: 'CASE-20261223-BBB22222',
        reporterUid: 'alice',
        targetUid: 'charlie',
        targetId: 'msg_202',
        reason: 'threats_violence',
        contextType: 'message',
        contextId: 'chat_ac',
        evidenceRef: 'chat:chat_ac/msg:msg_202',
        details: 'urgent threat',
        reviewStatus: 'in_review',
        severity: 'critical',
        assignedAdminUid: 'mod_1',
        suspiciousFlag: false,
        suspiciousReason: null,
        duplicateOfReportId: null,
        version: 1,
        resolutionReason: null,
        resolvedAtIso: null,
        enforcementAction: null,
        createdAtIso: todayIso,
        updatedAtIso: todayIso,
      },
      {
        reportId: 'rpt_q3',
        caseRef: 'CASE-20261223-CCC33333',
        reporterUid: 'dana',
        targetUid: 'eve',
        targetId: 'reel_303',
        reason: 'harassment',
        contextType: 'reel',
        contextId: 'reel_303',
        evidenceRef: 'reel:reel_303',
        details: 'resolved case',
        reviewStatus: 'resolved',
        severity: 'high',
        assignedAdminUid: 'mod_1',
        suspiciousFlag: false,
        suspiciousReason: null,
        duplicateOfReportId: null,
        version: 2,
        resolutionReason: 'Warning issued',
        resolvedAtIso: resolvedEnd,
        enforcementAction: 'warning_issued',
        createdAtIso: resolvedStart,
        updatedAtIso: resolvedEnd,
      },
      {
        reportId: 'rpt_q4',
        caseRef: 'CASE-20261223-DDD44444',
        reporterUid: 'dana',
        targetUid: 'frank',
        targetId: 'frank',
        reason: 'impersonation',
        contextType: 'user',
        contextId: 'frank',
        evidenceRef: 'user:frank',
        details: 'legacy dismissed',
        reviewStatus: 'dismissed',
        severity: 'high',
        assignedAdminUid: 'mod_1',
        suspiciousFlag: false,
        suspiciousReason: null,
        duplicateOfReportId: null,
        version: 2,
        resolutionReason: 'Not impersonation',
        resolvedAtIso: null,
        enforcementAction: 'none',
        createdAtIso: '2026-12-21T10:00:00.000Z',
        updatedAtIso: '2026-12-21T12:00:00.000Z',
      },
    ]
    for (const r of seedCases) store.seedReport(r)

    setTestTokenVerifier(async () => ({
      uid: 'mod_1',
      email: 'mod@travelmate.test',
      emailVerified: true,
      phoneNumber: '',
      signInProvider: 'google.com',
      isAnonymous: false,
      isVerifiedAccount: true,
      expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
      issuedAtSec: Math.floor(Date.now() / 1000),
      idToken: 'tok_mod',
    }))

    const app = express()
    app.use(express.json())
    app.use('/api/admin/moderation', createAdminModerationRouter({ store }))
    const srv = http.createServer(app)
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}/api/admin/moderation`
    const headers = { Authorization: 'Bearer tok_mod' }

    try {
      const ov = (await (await fetch(`${baseUrl}/overview`, { headers })).json()) as any
      assert.equal(ov.totalPending, 1)
      assert.equal(ov.underReview, 1)
      assert.equal(ov.urgent, 1) // critical in_review; resolved & dismissed excluded from urgent
      assert.equal(ov.resolved, 1)
      assert.equal(ov.rejected, 1) // maps legacy dismissed
      assert.equal(ov.resolvedSampleCount, 1)
      assert.ok(ov.avgResolutionHours >= 1.9 && ov.avgResolutionHours <= 2.1)

      // Pagination
      const p1 = (await (await fetch(`${baseUrl}/reports?page=1&pageSize=2&sort=severity`, { headers })).json()) as any
      assert.equal(p1.total, 4)
      assert.equal(p1.totalPages, 2)
      assert.equal(p1.items.length, 2)
      assert.equal(p1.items[0].reportId, 'rpt_q2') // critical first

      // Search & filters
      const searchRes = (await (await fetch(`${baseUrl}/reports?search=BBB22222`, { headers })).json()) as any
      assert.equal(searchRes.total, 1)
      assert.equal(searchRes.items[0].reportId, 'rpt_q2')

      const statusRes = (await (await fetch(`${baseUrl}/reports?status=rejected`, { headers })).json()) as any
      assert.equal(statusRes.total, 1)
      assert.equal(statusRes.items[0].reportId, 'rpt_q4')
    } finally {
      setTestTokenVerifier(null)
      srv.close()
    }
  })

  it('27. Phase 3.2: enforces state transitions, assignment, role-gated content removal & bounded temp restrictions, and optimistic locking (409)', async () => {
    const store = new InMemoryAdminModerationStore()
    store.seedModerator({
      uid: 'mod_junior',
      email: 'jr@travelmate.test',
      displayName: 'Junior',
      role: 'moderator',
      status: 'active',
      addedByUid: 'mod_senior',
      createdAtIso: '2026-12-23T00:00:00.000Z',
      updatedAtIso: '2026-12-23T00:00:00.000Z',
    })
    store.seedModerator({
      uid: 'mod_senior',
      email: 'sr@travelmate.test',
      displayName: 'Senior',
      role: 'senior_moderator',
      status: 'active',
      addedByUid: 'bootstrap',
      createdAtIso: '2026-12-23T00:00:00.000Z',
      updatedAtIso: '2026-12-23T00:00:00.000Z',
    })
    store.seedReport({
      reportId: 'rpt_wf_1',
      caseRef: 'CASE-20261223-WF000001',
      reporterUid: 'alice',
      targetUid: 'bob',
      targetId: 'post_99',
      reason: 'scam_fraud',
      contextType: 'post',
      contextId: 'post_99',
      evidenceRef: 'post:post_99',
      details: 'Fake booking scam',
      reviewStatus: 'pending',
      severity: 'high',
      assignedAdminUid: null,
      suspiciousFlag: false,
      suspiciousReason: null,
      duplicateOfReportId: null,
      version: 1,
      resolutionReason: null,
      resolvedAtIso: null,
      enforcementAction: null,
      createdAtIso: '2026-12-23T01:00:00.000Z',
      updatedAtIso: '2026-12-23T01:00:00.000Z',
    })
    store.seedReport({
      reportId: 'rpt_wf_2',
      caseRef: 'CASE-20261223-WF000002',
      reporterUid: 'alice',
      targetUid: 'carol',
      targetId: 'carol',
      reason: 'harassment',
      contextType: 'user',
      contextId: 'carol',
      evidenceRef: 'user:carol',
      details: 'Repeated harassment',
      reviewStatus: 'pending',
      severity: 'high',
      assignedAdminUid: null,
      suspiciousFlag: false,
      suspiciousReason: null,
      duplicateOfReportId: null,
      version: 1,
      resolutionReason: null,
      resolvedAtIso: null,
      enforcementAction: null,
      createdAtIso: '2026-12-23T02:00:00.000Z',
      updatedAtIso: '2026-12-23T02:00:00.000Z',
    })

    setTestTokenVerifier(async (tok) => ({
      uid: tok === 'tok_sr' ? 'mod_senior' : 'mod_junior',
      email: tok === 'tok_sr' ? 'sr@travelmate.test' : 'jr@travelmate.test',
      emailVerified: true,
      phoneNumber: '',
      signInProvider: 'google.com',
      isAnonymous: false,
      isVerifiedAccount: true,
      expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
      issuedAtSec: Math.floor(Date.now() / 1000),
      idToken: tok,
    }))

    const app = express()
    app.use(express.json())
    app.use('/api/admin/moderation', createAdminModerationRouter({ store }))
    const srv = http.createServer(app)
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}/api/admin/moderation`

    const act = (reportId: string, body: unknown, tok: string) =>
      fetch(`${baseUrl}/reports/${reportId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
        body: JSON.stringify(body),
      })

    try {
      // Client-supplied actorUid / role rejected -> 403
      assert.equal(
        (await act('rpt_wf_1', { action: 'start_review', expectedVersion: 1, actorUid: 'spoofed' }, 'tok_jr')).status,
        403
      )
      // Junior moderator cannot assign to someone else -> 403
      assert.equal(
        (await act('rpt_wf_1', { action: 'assign', expectedVersion: 1, assigneeUid: 'mod_senior' }, 'tok_jr')).status,
        403
      )
      // Junior moderator CAN self-assign -> 200 (version becomes 2)
      const selfAssign = await act('rpt_wf_1', { action: 'assign', expectedVersion: 1 }, 'tok_jr')
      assert.equal(selfAssign.status, 200)
      assert.equal(((await selfAssign.json()) as any).report.version, 2)

      // Concurrent stale version update -> 409 CONFLICT
      const conflictRes = await act('rpt_wf_1', { action: 'start_review', expectedVersion: 1 }, 'tok_sr')
      assert.equal(conflictRes.status, 409)

      // Reject without reason -> 400
      assert.equal(
        (await act('rpt_wf_1', { action: 'reject', expectedVersion: 2 }, 'tok_jr')).status,
        400
      )

      // Junior moderator cannot remove content or temp restrict -> 403
      assert.equal(
        (await act('rpt_wf_1', { action: 'remove_content', expectedVersion: 2, reason: 'Scam' }, 'tok_jr')).status,
        403
      )
      assert.equal(
        (await act('rpt_wf_2', { action: 'temp_restrict', expectedVersion: 1, reason: 'Abuse', durationHours: 24 }, 'tok_jr')).status,
        403
      )

      // Permanent / unbounded temp_restrict (>720h) denied -> 400
      assert.equal(
        (await act('rpt_wf_2', { action: 'temp_restrict', expectedVersion: 1, reason: 'Abuse', durationHours: 9999 }, 'tok_sr')).status,
        400
      )

      // Senior moderator removes content on rpt_wf_1 -> 200, resolves case
      const remRes = await act(
        'rpt_wf_1',
        { action: 'remove_content', expectedVersion: 2, reason: 'Confirmed phishing post' },
        'tok_sr'
      )
      assert.equal(remRes.status, 200)
      const remJson = (await remRes.json()) as any
      assert.equal(remJson.report.reviewStatus, 'resolved')
      assert.equal(remJson.report.enforcementAction, 'content_removed')
      assert.equal(remJson.upstreamContentDeletionExecuted, false)

      // Terminal case denies further transitions -> 400
      assert.equal(
        (await act('rpt_wf_1', { action: 'start_review', expectedVersion: 3 }, 'tok_sr')).status,
        400
      )

      // Senior moderator applies bounded temporary restriction (24h) on rpt_wf_2 -> 200
      const restrictRes = await act(
        'rpt_wf_2',
        { action: 'temp_restrict', expectedVersion: 1, reason: 'Confirmed harassment', durationHours: 24 },
        'tok_sr'
      )
      assert.equal(restrictRes.status, 200)
      const restrictJson = (await restrictRes.json()) as any
      assert.ok(restrictJson.expiresAtIso)
      assert.equal(restrictJson.durationHours, 24)
    } finally {
      setTestTokenVerifier(null)
      srv.close()
    }
  })

  it('28. Phase 3.2: protects private message evidence access with mandatory audit logging and denies audit tampering', async () => {
    const store = new InMemoryAdminModerationStore()
    store.seedModerator({
      uid: 'mod_v',
      email: 'v@travelmate.test',
      displayName: 'V',
      role: 'viewer',
      status: 'active',
      addedByUid: 'bootstrap',
      createdAtIso: '2026-12-23T00:00:00.000Z',
      updatedAtIso: '2026-12-23T00:00:00.000Z',
    })
    store.seedModerator({
      uid: 'mod_m',
      email: 'm@travelmate.test',
      displayName: 'M',
      role: 'moderator',
      status: 'active',
      addedByUid: 'bootstrap',
      createdAtIso: '2026-12-23T00:00:00.000Z',
      updatedAtIso: '2026-12-23T00:00:00.000Z',
    })
    store.seedReport({
      reportId: 'rpt_msg_1',
      caseRef: 'CASE-20261223-MSG00001',
      reporterUid: 'alice',
      targetUid: 'bob',
      targetId: 'msg_77',
      reason: 'privacy_violation',
      contextType: 'message',
      contextId: 'chat_alice_bob',
      evidenceRef: 'chat:chat_alice_bob/msg:msg_77',
      details: 'Shared personal address',
      reviewStatus: 'pending',
      severity: 'high',
      assignedAdminUid: null,
      suspiciousFlag: false,
      suspiciousReason: null,
      duplicateOfReportId: null,
      version: 1,
      resolutionReason: null,
      resolvedAtIso: null,
      enforcementAction: null,
      createdAtIso: '2026-12-23T03:00:00.000Z',
      updatedAtIso: '2026-12-23T03:00:00.000Z',
    })

    setTestTokenVerifier(async (tok) => ({
      uid: tok === 'tok_m' ? 'mod_m' : 'mod_v',
      email: tok === 'tok_m' ? 'm@travelmate.test' : 'v@travelmate.test',
      emailVerified: true,
      phoneNumber: '',
      signInProvider: 'google.com',
      isAnonymous: false,
      isVerifiedAccount: true,
      expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
      issuedAtSec: Math.floor(Date.now() / 1000),
      idToken: tok,
    }))

    const app = express()
    app.use(express.json())
    app.use('/api/admin/moderation', createAdminModerationRouter({ store }))
    const srv = http.createServer(app)
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}/api/admin/moderation`

    try {
      // Viewer cannot access private message evidence -> 403
      assert.equal(
        (await fetch(`${baseUrl}/reports/rpt_msg_1/evidence`, { headers: { Authorization: 'Bearer tok_v' } })).status,
        403
      )

      // Moderator can access minimal evidence pointer, MUST write evidence_accessed audit row, never fabricates body
      const evRes = await fetch(`${baseUrl}/reports/rpt_msg_1/evidence`, {
        headers: { Authorization: 'Bearer tok_m' },
      })
      assert.equal(evRes.status, 200)
      const evJson = (await evRes.json()) as any
      assert.equal(evJson.evidenceRef, 'chat:chat_alice_bob/msg:msg_77')
      assert.equal(evJson.messageBodyAvailable, false)

      const auditEntries = await store.listAuditForReport('rpt_msg_1')
      assert.equal(auditEntries.length, 1)
      assert.equal(auditEntries[0].action, 'evidence_accessed')
      assert.equal(auditEntries[0].eventScope, 'evidence')
      assert.equal(auditEntries[0].actorUid, 'mod_m')
      assert.ok(Object.isFrozen(auditEntries[0]))

      // Audit tampering explicitly denied with 403
      assert.equal(
        (await fetch(`${baseUrl}/audit`, { method: 'DELETE', headers: { Authorization: 'Bearer tok_m' } })).status,
        403
      )
      assert.equal(
        (await fetch(`${baseUrl}/audit/1`, { method: 'PATCH', headers: { Authorization: 'Bearer tok_m' } })).status,
        403
      )
      assert.equal(
        (await fetch(`${baseUrl}/audit/1`, { method: 'PUT', headers: { Authorization: 'Bearer tok_m' } })).status,
        403
      )
    } finally {
      setTestTokenVerifier(null)
      srv.close()
    }
  })

  it('29. Phase 3.2: moderator management guards against self-escalation and removing last active senior moderator', async () => {
    const store = new InMemoryAdminModerationStore()
    store.seedModerator({
      uid: 'sr_only',
      email: 'sr@travelmate.test',
      displayName: 'Senior Only',
      role: 'senior_moderator',
      status: 'active',
      addedByUid: 'bootstrap',
      createdAtIso: '2026-12-23T00:00:00.000Z',
      updatedAtIso: '2026-12-23T00:00:00.000Z',
    })
    store.seedModerator({
      uid: 'mod_reg',
      email: 'mod@travelmate.test',
      displayName: 'Regular Mod',
      role: 'moderator',
      status: 'active',
      addedByUid: 'sr_only',
      createdAtIso: '2026-12-23T00:00:00.000Z',
      updatedAtIso: '2026-12-23T00:00:00.000Z',
    })

    setTestTokenVerifier(async (tok) => ({
      uid: tok === 'tok_sr' ? 'sr_only' : 'mod_reg',
      email: tok === 'tok_sr' ? 'sr@travelmate.test' : 'mod@travelmate.test',
      emailVerified: true,
      phoneNumber: '',
      signInProvider: 'google.com',
      isAnonymous: false,
      isVerifiedAccount: true,
      expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
      issuedAtSec: Math.floor(Date.now() / 1000),
      idToken: tok,
    }))

    const app = express()
    app.use(express.json())
    app.use('/api/admin/moderation', createAdminModerationRouter({ store }))
    const srv = http.createServer(app)
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}/api/admin/moderation`

    try {
      // Regular moderator cannot add/promote themselves -> 403
      assert.equal(
        (
          await fetch(`${baseUrl}/moderators`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_mod' },
            body: JSON.stringify({ uid: 'mod_reg', role: 'senior_moderator' }),
          })
        ).status,
        403
      )

      // Cannot demote or revoke the last active senior moderator -> 400
      assert.equal(
        (
          await fetch(`${baseUrl}/moderators/sr_only`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_sr' },
            body: JSON.stringify({ role: 'moderator' }),
          })
        ).status,
        400
      )
      assert.equal(
        (await fetch(`${baseUrl}/moderators/sr_only`, { method: 'DELETE', headers: { Authorization: 'Bearer tok_sr' } })).status,
        400
      )

      // Adding a new moderator records immutable moderator_added audit log
      const addRes = await fetch(`${baseUrl}/moderators`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_sr' },
        body: JSON.stringify({ uid: 'mod_new', email: 'new@travelmate.test', role: 'viewer' }),
      })
      assert.equal(addRes.status, 201)
      const audits = await store.listAudit({ eventScope: 'moderator', page: 1, pageSize: 10 })
      assert.ok(audits.items.some((a) => a.action === 'moderator_added' && a.targetUid === 'mod_new'))
    } finally {
      setTestTokenVerifier(null)
      srv.close()
    }
  })

  it('30. Phase 3.2: fails closed with HTTP 503 (Retry-After) in production when Postgres is unavailable and validates Phase 3.2 migration', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-rpt-30-'))
    const outboxFile = path.join(tmpDir, 'outbox.json')
    const outbox = new FileReportOutboxStore(outboxFile)
    const verifier: ReportTargetVerifier = { verifyTarget: async () => ({ exists: true, authorized: true }) }
    setTestTokenVerifier(async () => ({
      uid: 'alice',
      email: 'alice@example.com',
      emailVerified: true,
      phoneNumber: '',
      signInProvider: 'password',
      isAnonymous: false,
      isVerifiedAccount: true,
      expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
      issuedAtSec: Math.floor(Date.now() / 1000),
      idToken: 'tok_alice',
    }))

    const app = express()
    app.use(express.json({ limit: '1mb' }))
    app.use(
      '/api',
      createReportingRouter({
        store: new UnconfiguredModerationReportStore(),
        outbox,
        targetVerifier: verifier,
        adminToken: 'ops-secret',
        requireDurableStore: true,
      })
    )
    const srv = http.createServer(app)
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${(srv.address() as any).port}`

    try {
      const res = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_alice' },
        body: JSON.stringify({ targetType: 'post', targetId: 'post_1', targetUid: 'bob', reason: 'spam' }),
      })
      assert.equal(res.status, 503)
      assert.equal(res.headers.get('retry-after'), '30')
      const json = (await res.json()) as any
      assert.equal(json.ok, false)
      assert.equal(json.retryable, true)
      assert.equal(json.code, 'DURABLE_STORAGE_UNAVAILABLE')
      assert.equal(fs.existsSync(outboxFile), false) // Must NOT silently fall back to ephemeral file in prod

      // Verify Phase 3.2 migration invariants
      const phase32Migration = fs.readFileSync(
        path.resolve(process.cwd(), 'supabase/migrations/20261223_phase32_admin_moderation.sql'),
        'utf8'
      )
      assert.ok(phase32Migration.includes('moderation_moderators'))
      assert.ok(phase32Migration.includes('moderation_user_actions'))
      assert.ok(phase32Migration.includes("'resolved'"))
      assert.ok(phase32Migration.includes("'rejected'"))
      assert.ok(phase32Migration.includes('add column if not exists version integer'))
      assert.ok(phase32Migration.includes('revoke all on table public.moderation_moderators from anon, authenticated'))
      assert.ok(phase32Migration.includes('revoke all on table public.moderation_user_actions from anon, authenticated'))
      assert.ok(phase32Migration.includes('trg_moderation_audit_immutable'))
    } finally {
      setTestTokenVerifier(null)
      srv.close()
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('31. Phase 3.3 PostgREST contract E2E: report submit, auth/spoof rejection, dedup, evidence audit, RBAC, 409 concurrency, DB revocation over bootstrap, outage 503 & recovery', async () => {
    const reports = new Map<string, any>()
    const audits: any[] = []
    const moderators = new Map<string, any>()
    const userActions = new Map<string, any>()
    let auditSeq = 1
    let dbDown = false

    const pgServer = http.createServer(async (req, res) => {
      res.setHeader('Content-Type', 'application/json')
      if (dbDown) {
        res.statusCode = 503
        res.end(JSON.stringify({ message: 'Simulated database outage' }))
        return
      }
      const parsed = new URL(req.url || '/', 'http://127.0.0.1')
      const table = parsed.pathname.replace(/^\/rest\/v1\//, '')
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(Buffer.from(c))
      const rawBody = Buffer.concat(chunks).toString('utf8')
      const body = rawBody ? JSON.parse(rawBody) : null
      const prefer = String(req.headers.prefer || '')

      const matchEq = (rowVal: any, filterVal: string | null) => {
        if (!filterVal || !filterVal.startsWith('eq.')) return true
        return String(rowVal ?? '') === filterVal.slice(3)
      }

      if (table === 'moderation_reports') {
        if (req.method === 'HEAD') {
          let list = Array.from(reports.values())
          const statusF = parsed.searchParams.get('review_status')
          if (statusF?.startsWith('eq.')) list = list.filter((r) => r.review_status === statusF.slice(3))
          else if (statusF?.startsWith('in.(')) {
            const set = new Set(statusF.slice(4, -1).split(','))
            list = list.filter((r) => set.has(r.review_status))
          }
          res.setHeader('content-range', `0-0/${list.length}`)
          res.statusCode = 200
          res.end()
          return
        }
        if (req.method === 'GET') {
          let list = Array.from(reports.values())
          if (parsed.searchParams.get('idempotency_key')) {
            list = list.filter((r) => matchEq(r.idempotency_key, parsed.searchParams.get('idempotency_key')))
          }
          if (parsed.searchParams.get('report_id')) {
            list = list.filter((r) => matchEq(r.report_id, parsed.searchParams.get('report_id')))
          }
          if (parsed.searchParams.get('reporter_uid')) {
            list = list.filter((r) => matchEq(r.reporter_uid, parsed.searchParams.get('reporter_uid')))
          }
          if (parsed.searchParams.get('or')) {
            // Confirm strict allowlist prevented PostgREST operator injection in search query
            const orExpr = parsed.searchParams.get('or') || ''
            assert.equal(orExpr.includes(';'), false)
            assert.equal(orExpr.includes('),'), false)
          }
          res.setHeader('content-range', `0-${Math.max(0, list.length - 1)}/${list.length}`)
          res.statusCode = 200
          res.end(JSON.stringify(list))
          return
        }
        if (req.method === 'POST') {
          const dup = Array.from(reports.values()).find((r) => r.idempotency_key === body.idempotency_key)
          if (dup) {
            res.statusCode = 201
            res.end(JSON.stringify([]))
            return
          }
          const saved = { version: 1, ...body }
          reports.set(saved.report_id, saved)
          res.statusCode = 201
          res.end(JSON.stringify([saved]))
          return
        }
        if (req.method === 'PATCH') {
          const id = (parsed.searchParams.get('report_id') || '').replace(/^eq\./, '')
          const verStr = (parsed.searchParams.get('version') || '').replace(/^eq\./, '')
          const existing = reports.get(id)
          if (!existing || (verStr && Number(existing.version) !== Number(verStr))) {
            res.statusCode = 200
            res.end(JSON.stringify([]))
            return
          }
          const next = { ...existing, ...body }
          reports.set(id, next)
          res.statusCode = 200
          res.end(JSON.stringify([next]))
          return
        }
      }

      if (table === 'moderation_audit_log') {
        if (req.method === 'GET') {
          let list = audits.slice()
          if (parsed.searchParams.get('report_id')) {
            list = list.filter((a) => matchEq(a.report_id, parsed.searchParams.get('report_id')))
          }
          res.setHeader('content-range', `0-${Math.max(0, list.length - 1)}/${list.length}`)
          res.statusCode = 200
          res.end(JSON.stringify(list))
          return
        }
        if (req.method === 'POST') {
          audits.push({ id: auditSeq++, ...body })
          res.statusCode = 201
          res.end(prefer.includes('minimal') ? '' : JSON.stringify([{ id: auditSeq - 1, ...body }]))
          return
        }
      }

      if (table === 'moderation_moderators') {
        if (req.method === 'HEAD') {
          let list = Array.from(moderators.values())
          if (parsed.searchParams.get('status')) {
            list = list.filter((m) => matchEq(m.status, parsed.searchParams.get('status')))
          }
          if (parsed.searchParams.get('role')) {
            list = list.filter((m) => matchEq(m.role, parsed.searchParams.get('role')))
          }
          res.setHeader('content-range', `0-0/${list.length}`)
          res.statusCode = 200
          res.end()
          return
        }
        if (req.method === 'GET') {
          let list = Array.from(moderators.values())
          if (parsed.searchParams.get('uid')) {
            list = list.filter((m) => matchEq(m.uid, parsed.searchParams.get('uid')))
          }
          res.statusCode = 200
          res.end(JSON.stringify(list))
          return
        }
        if (req.method === 'POST') {
          const prev = moderators.get(body.uid)
          const saved = { created_at: prev?.created_at || new Date().toISOString(), ...prev, ...body }
          moderators.set(saved.uid, saved)
          res.statusCode = 201
          res.end(JSON.stringify([saved]))
          return
        }
      }

      if (table === 'moderation_user_actions') {
        if (req.method === 'GET') {
          let list = Array.from(userActions.values())
          if (parsed.searchParams.get('report_id')) {
            list = list.filter((a) => matchEq(a.report_id, parsed.searchParams.get('report_id')))
          }
          if (parsed.searchParams.get('target_uid')) {
            list = list.filter((a) => matchEq(a.target_uid, parsed.searchParams.get('target_uid')))
          }
          res.statusCode = 200
          res.end(JSON.stringify(list))
          return
        }
        if (req.method === 'POST') {
          if (body.idempotency_key) {
            const dup = Array.from(userActions.values()).find((a) => a.idempotency_key === body.idempotency_key)
            if (dup) {
              res.statusCode = 409
              res.end(JSON.stringify({ message: 'Duplicate enforcement action' }))
              return
            }
          }
          userActions.set(body.action_id, { ...body })
          res.statusCode = 201
          res.end('')
          return
        }
        if (req.method === 'PATCH') {
          const id = (parsed.searchParams.get('action_id') || '').replace(/^eq\./, '')
          const existing = userActions.get(id)
          if (!existing) {
            res.statusCode = 200
            res.end(JSON.stringify([]))
            return
          }
          const next = { ...existing, ...body }
          userActions.set(id, next)
          res.statusCode = 200
          res.end(JSON.stringify([next]))
          return
        }
      }

      res.statusCode = 404
      res.end(JSON.stringify({ error: 'Not found' }))
    })

    await new Promise<void>((resolve) => pgServer.listen(0, '127.0.0.1', () => resolve()))
    const pgUrl = `http://127.0.0.1:${(pgServer.address() as any).port}`
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-p33-'))
    const outboxFile = path.join(tmpDir, 'outbox.json')

    const tokenMap: Record<string, VerifiedAuthUser> = {
      tok_user: makeVerifiedUser({ uid: 'user_1', email: 'u1@example.com' }),
      tok_viewer: makeVerifiedUser({ uid: 'mod_viewer', email: 'viewer@example.com' }),
      tok_mod: makeVerifiedUser({ uid: 'mod_regular', email: 'mod@example.com' }),
      tok_senior: makeVerifiedUser({ uid: 'mod_senior', email: 'senior@example.com' }),
    }
    setTestTokenVerifier(async (tok) => {
      const u = tokenMap[tok]
      if (!u) throw new Error('Invalid token')
      return u
    })

    moderators.set('mod_viewer', {
      uid: 'mod_viewer',
      email: 'viewer@example.com',
      role: 'viewer',
      status: 'active',
      added_by_uid: 'mod_senior',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    moderators.set('mod_regular', {
      uid: 'mod_regular',
      email: 'mod@example.com',
      role: 'moderator',
      status: 'active',
      added_by_uid: 'mod_senior',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    moderators.set('mod_senior', {
      uid: 'mod_senior',
      email: 'senior@example.com',
      role: 'senior_moderator',
      status: 'active',
      added_by_uid: 'bootstrap',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })

    const verifier: ReportTargetVerifier = {
      verifyTarget: async () => ({ exists: true, authorized: true }),
    }
    const reportStore = new PostgresRestModerationReportStore(pgUrl, 'test-service-key')
    const adminStore = new PostgresRestAdminModerationStore(pgUrl, 'test-service-key')

    const app = express()
    app.use(express.json({ limit: '1mb' }))
    app.use(
      '/api',
      createReportingRouter({
        store: reportStore,
        outbox: new FileReportOutboxStore(outboxFile),
        targetVerifier: verifier,
        requireDurableStore: true,
      })
    )
    app.use(
      '/api/admin/moderation',
      createAdminModerationRouter({
        store: adminStore,
        contentExecutor: new UnconfiguredContentRemovalExecutor(),
        // Verify DB revocation overrides env bootstrap immediately
        bootstrapUids: new Set(['mod_regular']),
      })
    )

    const apiSrv = http.createServer(app)
    await new Promise<void>((resolve) => apiSrv.listen(0, '127.0.0.1', () => resolve()))
    const baseUrl = `http://127.0.0.1:${(apiSrv.address() as any).port}`

    try {
      // Scenario 2: unauthenticated submission rejected
      const unauthRes = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType: 'post', targetId: 'post_a', targetUid: 'bad_actor', reason: 'spam' }),
      })
      assert.equal(unauthRes.status, 401)

      // Scenario 3: spoofed reporterUid rejected
      const spoofRes = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_user' },
        body: JSON.stringify({
          reporterUid: 'someone_else',
          targetType: 'post',
          targetId: 'post_a',
          targetUid: 'bad_actor',
          reason: 'spam',
        }),
      })
      assert.equal(spoofRes.status, 403)

      // Scenario 1 & 4: valid authenticated report persists in PostgREST
      const submitRes = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_user' },
        body: JSON.stringify({
          targetType: 'story',
          targetId: 'story_123',
          targetUid: 'bad_actor',
          reason: 'harassment',
          details: 'Abusive travel story',
        }),
      })
      assert.equal(submitRes.status, 201)
      const submitted = (await submitRes.json()) as any
      assert.equal(submitted.ingestionStatus, 'ingested')
      assert.equal(reports.size, 1)

      // Search injection hardening check
      const searchRes = await fetch(
        `${baseUrl}/api/admin/moderation/reports?search=${encodeURIComponent('case),is_admin.eq.true;drop')}`,
        { headers: { Authorization: 'Bearer tok_mod' } }
      )
      assert.equal(searchRes.status, 200)

      // Scenario 5 & 6: moderator investigates & evidence access writes immutable audit row
      const detailRes = await fetch(`${baseUrl}/api/admin/moderation/reports/${submitted.reportId}`, {
        headers: { Authorization: 'Bearer tok_mod' },
      })
      assert.equal(detailRes.status, 200)
      const evRes = await fetch(`${baseUrl}/api/admin/moderation/reports/${submitted.reportId}/evidence`, {
        headers: { Authorization: 'Bearer tok_mod' },
      })
      assert.equal(evRes.status, 200)
      const evJson = (await evRes.json()) as any
      assert.equal(evJson.messageBodyAvailable, false)
      assert.ok(audits.some((a) => a.report_id === submitted.reportId && a.action === 'evidence_accessed'))

      // Scenario 7: viewer cannot enforce or inspect evidence
      const viewerEnforceRes = await fetch(`${baseUrl}/api/admin/moderation/reports/${submitted.reportId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_viewer' },
        body: JSON.stringify({ action: 'start_review', expectedVersion: 1 }),
      })
      assert.equal(viewerEnforceRes.status, 403)

      // Scenario 8: senior moderator assigns case; regular moderator cannot assign others
      const modAssignOther = await fetch(`${baseUrl}/api/admin/moderation/reports/${submitted.reportId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_mod' },
        body: JSON.stringify({ action: 'assign', assigneeUid: 'mod_viewer', expectedVersion: 1 }),
      })
      assert.equal(modAssignOther.status, 403)

      const seniorAssign = await fetch(`${baseUrl}/api/admin/moderation/reports/${submitted.reportId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_senior' },
        body: JSON.stringify({ action: 'assign', assigneeUid: 'mod_regular', expectedVersion: 1 }),
      })
      assert.equal(seniorAssign.status, 200)
      const assignedJson = (await seniorAssign.json()) as any
      assert.equal(assignedJson.report.version, 2)

      // Scenario 9: stale expectedVersion returns HTTP 409 Conflict
      const staleAction = await fetch(`${baseUrl}/api/admin/moderation/reports/${submitted.reportId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_mod' },
        body: JSON.stringify({ action: 'start_review', expectedVersion: 1 }),
      })
      assert.equal(staleAction.status, 409)

      // Scenario 10: revoking moderator (even when listed in bootstrapUids!) immediately revokes access
      const revokeRes = await fetch(`${baseUrl}/api/admin/moderation/moderators/mod_regular`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer tok_senior' },
      })
      assert.equal(revokeRes.status, 200)
      const revokedAttempt = await fetch(`${baseUrl}/api/admin/moderation/me`, {
        headers: { Authorization: 'Bearer tok_mod' },
      })
      assert.equal(revokedAttempt.status, 403)

      // Last active senior moderator cannot be revoked
      const revokeLastSenior = await fetch(`${baseUrl}/api/admin/moderation/moderators/mod_senior`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer tok_senior' },
      })
      assert.equal(revokeLastSenior.status, 400)

      // Scenario 13: DB outage produces truthful retryable 503 with zero ephemeral fallback file
      dbDown = true
      const outageRes = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_user' },
        body: JSON.stringify({
          targetType: 'post',
          targetId: 'post_outage',
          targetUid: 'bad_actor',
          reason: 'spam',
        }),
      })
      assert.equal(outageRes.status, 503)
      const outageJson = (await outageRes.json()) as any
      assert.equal(outageJson.retryable, true)
      assert.equal(fs.existsSync(outboxFile), false)

      // Scenario 14: DB recovery creates report once and duplicate retry produces zero duplicate rows
      dbDown = false
      const recover1 = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_user' },
        body: JSON.stringify({
          targetType: 'post',
          targetId: 'post_outage',
          targetUid: 'bad_actor',
          reason: 'spam',
        }),
      })
      assert.equal(recover1.status, 201)
      const recover2 = await fetch(`${baseUrl}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_user' },
        body: JSON.stringify({
          targetType: 'post',
          targetId: 'post_outage',
          targetUid: 'bad_actor',
          reason: 'spam',
        }),
      })
      assert.equal(recover2.status, 200)
      assert.equal(((await recover2.json()) as any).duplicate, true)
      assert.equal(reports.size, 2)
    } finally {
      setTestTokenVerifier(null)
      apiSrv.close()
      pgServer.close()
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('32. Phase 3.3 Content Enforcement Executor: canonical paths, ownership safety, idempotency, IAM pending, failure recording & retry (Scenarios 11 & 12)', async () => {
    const docs = new Map<string, { fields: Record<string, any>; updateTime: string }>()
    docs.set('sharedFeed/post_target', {
      fields: { authorUid: { stringValue: 'author_bad' }, itemType: { stringValue: 'post' } },
      updateTime: '2026-12-24T00:00:01Z',
    })
    docs.set('sharedFeed/post_unrelated', {
      fields: { authorUid: { stringValue: 'author_good' }, itemType: { stringValue: 'post' } },
      updateTime: '2026-12-24T00:00:01Z',
    })
    docs.set('sharedFeed/reel_target', {
      fields: { authorUid: { stringValue: 'author_bad' }, itemType: { stringValue: 'reel' } },
      updateTime: '2026-12-24T00:00:01Z',
    })
    docs.set('sharedFeed/post_target/comments/c_bad', {
      fields: { authorUid: { stringValue: 'author_bad' } },
      updateTime: '2026-12-24T00:00:01Z',
    })
    docs.set('stories/story_bad', {
      fields: { ownerUid: { stringValue: 'author_bad' } },
      updateTime: '2026-12-24T00:00:01Z',
    })

    let simulateDeleteError = false
    let simulateForbidden = false

    const fsMock = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json')
      const parsed = new URL(req.url || '/', 'http://127.0.0.1')
      const prefix = '/v1/projects/proj-test/databases/(default)/documents/'
      if (!parsed.pathname.startsWith(prefix)) {
        res.statusCode = 404
        res.end(JSON.stringify({ error: 'bad path' }))
        return
      }
      const docPath = parsed.pathname.slice(prefix.length).split('/').map(decodeURIComponent).join('/')
      if (simulateForbidden) {
        res.statusCode = 403
        res.end(JSON.stringify({ error: 'IAM denied' }))
        return
      }
      if (req.method === 'GET') {
        const doc = docs.get(docPath)
        if (!doc) {
          res.statusCode = 404
          res.end(JSON.stringify({ error: 'not found' }))
          return
        }
        res.statusCode = 200
        res.end(JSON.stringify(doc))
        return
      }
      if (req.method === 'DELETE') {
        if (simulateDeleteError) {
          res.statusCode = 500
          res.end(JSON.stringify({ error: 'upstream boom' }))
          return
        }
        const doc = docs.get(docPath)
        if (!doc) {
          res.statusCode = 404
          res.end(JSON.stringify({ error: 'not found' }))
          return
        }
        const expectedUpdateTime = parsed.searchParams.get('currentDocument.updateTime')
        assert.equal(expectedUpdateTime, doc.updateTime)
        docs.delete(docPath)
        res.statusCode = 200
        res.end(JSON.stringify({}))
        return
      }
      res.statusCode = 405
      res.end()
    })

    await new Promise<void>((resolve) => fsMock.listen(0, '127.0.0.1', () => resolve()))
    const apiBaseUrl = `http://127.0.0.1:${(fsMock.address() as any).port}`

    try {
      // Path resolver blocks private messages & path traversal
      assert.equal(
        resolveEnforcementTarget({ targetType: 'message', targetId: 'm1', contextId: 'chat1' }).supported,
        false
      )
      assert.equal(
        resolveEnforcementTarget({ targetType: 'post', targetId: '../users/secret', contextId: '' }).supported,
        false
      )
      assert.notEqual(
        computeEnforcementIdempotencyKey({ reportId: 'r1', targetType: 'post', targetId: 'p1', contextId: '' }),
        computeEnforcementIdempotencyKey({ reportId: 'r2', targetType: 'post', targetId: 'p1', contextId: '' })
      )

      const executor = new FirestoreAdminRestContentRemovalExecutor({
        projectId: 'proj-test',
        databaseId: '(default)',
        apiBaseUrl,
        getAccessToken: async () => 'mock-adc-token',
      })

      // Refuse deletion when owner UID does not match reported user
      const mismatch = await executor.removeContent({
        reportId: 'r_mismatch',
        caseRef: 'CASE-20261224-MISMATCH',
        actionId: 'a1',
        actorUid: 'mod_senior',
        targetUid: 'author_bad',
        targetType: 'post',
        targetId: 'post_unrelated',
        contextId: 'post_unrelated',
        reason: 'Wrong author reported',
      })
      assert.equal(mismatch.status, 'failed')
      assert.equal(mismatch.executed, false)
      assert.equal(mismatch.errorCode, 'OWNERSHIP_MISMATCH')
      assert.equal(docs.has('sharedFeed/post_unrelated'), true)

      // Refuse deletion when itemType mismatches report type
      const typeMismatch = await executor.removeContent({
        reportId: 'r_type',
        caseRef: 'CASE-20261224-TYPE0001',
        actionId: 'a2',
        actorUid: 'mod_senior',
        targetUid: 'author_bad',
        targetType: 'post',
        targetId: 'reel_target',
        contextId: 'reel_target',
        reason: 'Wrong item type',
      })
      assert.equal(typeMismatch.status, 'failed')
      assert.equal(typeMismatch.errorCode, 'TARGET_TYPE_MISMATCH')
      assert.equal(docs.has('sharedFeed/reel_target'), true)

      // IAM 403 maps truthfully to pending
      simulateForbidden = true
      const iamPending = await executor.removeContent({
        reportId: 'r_iam',
        caseRef: 'CASE-20261224-IAM00001',
        actionId: 'a3',
        actorUid: 'mod_senior',
        targetUid: 'author_bad',
        targetType: 'story',
        targetId: 'story_bad',
        contextId: 'story_bad',
        reason: 'Policy violation',
      })
      assert.equal(iamPending.status, 'pending')
      assert.equal(iamPending.executed, false)
      assert.equal(iamPending.errorCode, 'IAM_PERMISSION_DENIED')
      simulateForbidden = false

      // Upstream 500 failure tracked honestly via router & retried to executed
      const memStore = new InMemoryAdminModerationStore()
      memStore.seedModerator({
        uid: 'mod_senior',
        email: 'senior@example.com',
        displayName: 'Senior',
        role: 'senior_moderator',
        status: 'active',
        addedByUid: 'bootstrap',
        createdAtIso: new Date().toISOString(),
        updatedAtIso: new Date().toISOString(),
      })
      const baseReport: AdminModerationReport = {
        reportId: 'rpt_enforce_1',
        caseRef: 'CASE-20261224-ENF00001',
        reporterUid: 'user_r',
        targetUid: 'author_bad',
        targetId: 'post_target',
        reason: 'spam',
        contextType: 'post',
        contextId: 'post_target',
        evidenceRef: 'post:post_target',
        details: 'Spam post',
        reviewStatus: 'in_review',
        severity: 'normal',
        assignedAdminUid: 'mod_senior',
        suspiciousFlag: false,
        suspiciousReason: null,
        duplicateOfReportId: null,
        version: 1,
        resolutionReason: null,
        resolvedAtIso: null,
        enforcementAction: null,
        createdAtIso: new Date().toISOString(),
        updatedAtIso: new Date().toISOString(),
      }
      memStore.seedReport(baseReport)

      setTestTokenVerifier(async () => makeVerifiedUser({ uid: 'mod_senior', email: 'senior@example.com' }))
      const app = express()
      app.use(express.json())
      app.use(
        '/api/admin/moderation',
        createAdminModerationRouter({ store: memStore, contentExecutor: executor })
      )
      const modSrv = http.createServer(app)
      await new Promise<void>((resolve) => modSrv.listen(0, '127.0.0.1', () => resolve()))
      const modUrl = `http://127.0.0.1:${(modSrv.address() as any).port}`

      try {
        simulateDeleteError = true
        const failRes = await fetch(`${modUrl}/api/admin/moderation/reports/rpt_enforce_1/actions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_s' },
          body: JSON.stringify({ action: 'remove_content', expectedVersion: 1, reason: 'Confirmed spam' }),
        })
        assert.equal(failRes.status, 200)
        const failJson = (await failRes.json()) as any
        assert.equal(failJson.enforcementStatus, 'failed')
        assert.equal(failJson.upstreamContentDeletionExecuted, false)
        assert.equal(docs.has('sharedFeed/post_target'), true)
        assert.equal(docs.has('sharedFeed/post_unrelated'), true)

        // Retry after upstream recovers -> executed, only target doc deleted
        simulateDeleteError = false
        const retryRes = await fetch(`${modUrl}/api/admin/moderation/reports/rpt_enforce_1/enforcement/retry`, {
          method: 'POST',
          headers: { Authorization: 'Bearer tok_s' },
        })
        assert.equal(retryRes.status, 200)
        const retryJson = (await retryRes.json()) as any
        assert.equal(retryJson.enforcementStatus, 'executed')
        assert.equal(retryJson.upstreamContentDeletionExecuted, true)
        assert.equal(docs.has('sharedFeed/post_target'), false)
        assert.equal(docs.has('sharedFeed/post_unrelated'), true)

        // Repeat retry is idempotent
        const repeatRes = await fetch(`${modUrl}/api/admin/moderation/reports/rpt_enforce_1/enforcement/retry`, {
          method: 'POST',
          headers: { Authorization: 'Bearer tok_s' },
        })
        assert.equal(((await repeatRes.json()) as any).alreadyExecuted, true)

        // Comment & story & reel removal succeed cleanly; unrelated docs untouched
        const commentDel = await executor.removeContent({
          reportId: 'r_c', caseRef: 'CASE-20261224-CMT00001', actionId: 'ac', actorUid: 'mod_senior',
          targetUid: 'author_bad', targetType: 'comment', targetId: 'c_bad', contextId: 'post_target', reason: 'abuse',
        })
        const reelDel = await executor.removeContent({
          reportId: 'r_rl', caseRef: 'CASE-20261224-REL00001', actionId: 'ar', actorUid: 'mod_senior',
          targetUid: 'author_bad', targetType: 'reel', targetId: 'reel_target', contextId: 'reel_target', reason: 'scam',
        })
        const storyDel = await executor.removeContent({
          reportId: 'r_st', caseRef: 'CASE-20261224-STR00001', actionId: 'as', actorUid: 'mod_senior',
          targetUid: 'author_bad', targetType: 'story', targetId: 'story_bad', contextId: 'story_bad', reason: 'harassment',
        })
        assert.equal(commentDel.status, 'executed')
        assert.equal(reelDel.status, 'executed')
        assert.equal(storyDel.status, 'executed')
        assert.equal(docs.has('sharedFeed/post_unrelated'), true)

        // Already-deleted doc is idempotent executed
        const alreadyGone = await executor.removeContent({
          reportId: 'r_st', caseRef: 'CASE-20261224-STR00001', actionId: 'as2', actorUid: 'mod_senior',
          targetUid: 'author_bad', targetType: 'story', targetId: 'story_bad', contextId: 'story_bad', reason: 'harassment',
        })
        assert.equal(alreadyGone.status, 'executed')
        assert.equal(alreadyGone.alreadyRemoved, true)

        const audits = memStore.getAllAuditsRaw()
        assert.ok(audits.some((a) => a.action === 'enforcement_requested'))
        assert.ok(audits.some((a) => a.action === 'enforcement_failed'))
        assert.ok(audits.some((a) => a.action === 'enforcement_executed'))
      } finally {
        setTestTokenVerifier(null)
        modSrv.close()
      }
    } finally {
      fsMock.close()
    }
  })

  it('33. Phase 3.3 Readiness & Migration Invariants: moderation schema probe detects missing Phase 3.3 columns; SQL migration and CI workflow stay hardened', async () => {
    let missingEnforcementColumn = false
    const probeSrv = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json')
      const url = req.url || ''
      if (url.includes('moderation_user_actions') && missingEnforcementColumn) {
        res.statusCode = 400
        res.end(JSON.stringify({ message: 'column enforcement_status does not exist' }))
        return
      }
      res.statusCode = 200
      res.end(JSON.stringify([]))
    })
    await new Promise<void>((resolve) => probeSrv.listen(0, '127.0.0.1', () => resolve()))
    const probeUrl = `http://127.0.0.1:${(probeSrv.address() as any).port}`

    try {
      const okReport = await evaluateProductionReadiness({
        productionMode: true,
        probeExternal: true,
        credentialKind: 'postgres-rest',
        rateLimitKind: 'redis-rest',
        geminiConfigured: true,
        env: {
          CREDENTIALS_STORE_URL: probeUrl,
          CREDENTIALS_SERVICE_KEY: 'svc-key',
          RATE_LIMIT_REDIS_URL: 'http://127.0.0.1:1',
          RATE_LIMIT_REDIS_TOKEN: 'tok',
        },
      })
      assert.equal(okReport.checks.moderationStore?.status, 'ok')
      assert.equal(okReport.checks.moderationStore?.migrationApplied, true)

      missingEnforcementColumn = true
      const missingReport = await evaluateProductionReadiness({
        productionMode: true,
        probeExternal: true,
        credentialKind: 'postgres-rest',
        rateLimitKind: 'redis-rest',
        geminiConfigured: true,
        env: {
          CREDENTIALS_STORE_URL: probeUrl,
          CREDENTIALS_SERVICE_KEY: 'svc-key',
          RATE_LIMIT_REDIS_URL: 'http://127.0.0.1:1',
          RATE_LIMIT_REDIS_TOKEN: 'tok',
        },
      })
      assert.equal(missingReport.checks.moderationStore?.status, 'error')
      assert.equal(missingReport.checks.moderationStore?.migrationApplied, false)
    } finally {
      probeSrv.close()
    }

    const phase33Migration = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261224_phase33_enforcement_lifecycle.sql'),
      'utf8'
    )
    assert.ok(phase33Migration.includes("'story'"))
    assert.ok(phase33Migration.includes("'requested', 'pending', 'executed', 'failed'"))
    assert.ok(phase33Migration.includes('idx_moderation_user_actions_idempotency'))
    assert.ok(phase33Migration.includes('enforcement_requested'))
    assert.ok(phase33Migration.includes('enforcement_pending_iam'))
    assert.ok(phase33Migration.includes('enforcement_executed'))
    assert.ok(phase33Migration.includes('enforcement_failed'))
    assert.ok(phase33Migration.includes('trg_moderation_audit_immutable'))

    const ciWorkflow = fs.readFileSync(
      path.resolve(process.cwd(), '.github/workflows/security-verification.yml'),
      'utf8'
    )
    assert.ok(ciWorkflow.includes('java-version: \'21\''))
    assert.ok(ciWorkflow.includes('firebase emulators:exec --only firestore --project demo-travelmate'))
    assert.ok(ciWorkflow.includes('npm run test:security'))
    assert.ok(ciWorkflow.includes('npm run lint'))
    assert.ok(ciWorkflow.includes('npm run build'))
    assert.equal(ciWorkflow.includes('secrets.'), false)
  })

  it('34. Phase 3.4: fails closed (503) in production on Redis outage, rejects Redis command errors, verifies adminModeration policy, contentEnforcement readiness, CI lockfile & dependency floors', async () => {
    let mode: 'ok' | 'cmd_error' | 'invalid_count' | 'outage' = 'ok'
    const redisSrv = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json')
      if (mode === 'outage') {
        res.statusCode = 503
        res.end(JSON.stringify({ error: 'Redis down' }))
        return
      }
      if (mode === 'cmd_error') {
        res.statusCode = 200
        res.end(JSON.stringify([{ error: 'NOPERM' }, { result: 1 }]))
        return
      }
      if (mode === 'invalid_count') {
        res.statusCode = 200
        res.end(JSON.stringify([{ result: 0 }, { result: 1 }]))
        return
      }
      res.statusCode = 200
      res.end(JSON.stringify([{ result: 1 }, { result: 1 }]))
    })
    await new Promise<void>((resolve) => redisSrv.listen(0, '127.0.0.1', () => resolve()))
    const redisUrl = `http://127.0.0.1:${(redisSrv.address() as any).port}`

    const prevStore = new InMemoryRateLimitStore()
    try {
      const prodRedis = new RedisRestRateLimitStore(redisUrl, 'tok', new InMemoryRateLimitStore(), {
        failClosedInProduction: true,
      })
      assert.equal(prodRedis.getStats().failClosedInProduction, true)
      setRateLimitStore(prodRedis)

      const adminPolicy = RATE_LIMIT_POLICIES.adminModeration()
      assert.equal(adminPolicy.name, 'admin_mod_user')

      // Healthy Redis allows request
      const okRes = await prodRedis.increment('admin_mod_user:mod1', 60_000, 10)
      assert.equal(okRes.allowed, true)
      assert.equal(okRes.degraded, false)

      // Command-level error MUST NOT silently count as 1; must fail closed in prod
      mode = 'cmd_error'
      for (const prefix of ['auth_fail_user:a', 'live_ticket_user:a', 'ai_user:a', 'reports_user_hour:a', 'admin_mod_user:a']) {
        const res = await prodRedis.increment(prefix, 60_000, 10)
        assert.equal(res.allowed, false, `Expected fail-closed for ${prefix}`)
        assert.equal(res.serviceUnavailable, true, `Expected serviceUnavailable for ${prefix}`)
        assert.equal(res.retryAfterSec, 15)
      }

      // Invalid zero count MUST fail closed
      mode = 'invalid_count'
      const invalidRes = await prodRedis.increment('auth_fail_ip:1.2.3.4', 60_000, 10)
      assert.equal(invalidRes.allowed, false)
      assert.equal(invalidRes.serviceUnavailable, true)

      // Express helper maps serviceUnavailable to HTTP 503 with Retry-After: 15
      mode = 'outage'
      const app = express()
      app.get('/probe-rl', async (req, res) => {
        const ok = await enforceHttpRateLimit(req, res, [
          { policy: RATE_LIMIT_POLICIES.adminModeration(), key: 'mod_outage' },
        ])
        if (ok) res.json({ ok: true })
      })
      const httpSrv = http.createServer(app)
      await new Promise<void>((resolve) => httpSrv.listen(0, '127.0.0.1', () => resolve()))
      try {
        const outResp = await fetch(`http://127.0.0.1:${(httpSrv.address() as any).port}/probe-rl`)
        assert.equal(outResp.status, 503)
        assert.equal(outResp.headers.get('retry-after'), '15')
        const outJson = (await outResp.json()) as any
        assert.equal(outJson.code, 'RATE_LIMIT_UNAVAILABLE')
        assert.equal(outJson.retryable, true)
      } finally {
        httpSrv.close()
      }

      // Readiness reports contentEnforcement truthfully when disabled
      const disabledReport = await evaluateProductionReadiness({
        productionMode: false,
        probeExternal: false,
        credentialKind: 'file',
        rateLimitKind: 'memory',
        geminiConfigured: true,
        env: { ENABLE_FIRESTORE_CONTENT_ENFORCEMENT: '' },
      })
      assert.equal(disabledReport.checks.contentEnforcement?.status, 'warning')
      assert.equal(disabledReport.checks.contentEnforcement?.backend, 'unconfigured')

      // Enabled with explicit token passes readiness check without claiming ADC probe
      const tokenReport = await evaluateProductionReadiness({
        productionMode: false,
        probeExternal: false,
        credentialKind: 'file',
        rateLimitKind: 'memory',
        geminiConfigured: true,
        env: {
          ENABLE_FIRESTORE_CONTENT_ENFORCEMENT: 'true',
          FIRESTORE_ADMIN_ACCESS_TOKEN: 'ephemeral-test-token',
        },
      })
      assert.equal(tokenReport.checks.contentEnforcement?.status, 'ok')
      assert.equal(tokenReport.checks.contentEnforcement?.backend, 'firestore-adc-rest')
    } finally {
      setRateLimitStore(prevStore)
      redisSrv.close()
    }

    // Verify lockfile-aware CI and dependency patch floors
    const ciWorkflow = fs.readFileSync(
      path.resolve(process.cwd(), '.github/workflows/security-verification.yml'),
      'utf8'
    )
    assert.ok(ciWorkflow.includes('bun install --frozen-lockfile'))
    assert.ok(ciWorkflow.includes('bun audit --audit-level=high'))
    assert.ok(ciWorkflow.includes('oven-sh/setup-bun@v2'))

    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'))
    assert.ok(String(pkg.dependencies.vite).includes('8.3.8'))
    assert.equal(pkg.overrides['body-parser'], '^1.20.9')
    assert.equal(pkg.overrides.dompurify, '^3.5.2')
    assert.equal(pkg.overrides['es-toolkit'], '^1.53.1')
    assert.equal(pkg.overrides.ws, '8.23.2')
  })

  it('35. Phase 3.5.2: verifies moderation_reports ON CONFLICT idempotency contract (duplicate, distinct, NULL keys), moderation_user_actions 409 contract, and migration safety invariants', async () => {
    const reportsById = new Map<string, any>()
    const userActionKeys = new Set<string>()
    let sawReportOnConflict = false
    let sawActionOnConflict = false

    const mockPg = http.createServer(async (req, res) => {
      res.setHeader('Content-Type', 'application/json')
      const parsed = new URL(req.url || '/', 'http://127.0.0.1')
      const table = parsed.pathname.replace(/^\/rest\/v1\//, '')
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(Buffer.from(c))
      const raw = Buffer.concat(chunks).toString('utf8')
      const body = raw ? JSON.parse(raw) : null

      if (table === 'moderation_reports') {
        if (req.method === 'POST') {
          if (parsed.searchParams.get('on_conflict') === 'idempotency_key') {
            sawReportOnConflict = true
          }
          // Non-partial UNIQUE semantics: multiple NULLs permitted; duplicate non-null returns []
          if (body.idempotency_key !== null && body.idempotency_key !== undefined) {
            const existing = Array.from(reportsById.values()).find(
              (r) => r.idempotency_key === body.idempotency_key
            )
            if (existing) {
              res.statusCode = 201
              res.end(JSON.stringify([]))
              return
            }
          }
          reportsById.set(body.report_id, { version: 1, ...body })
          res.statusCode = 201
          res.end(JSON.stringify([{ version: 1, ...body }]))
          return
        }
        if (req.method === 'GET') {
          const idem = (parsed.searchParams.get('idempotency_key') || '').replace(/^eq\./, '')
          const list = idem
            ? Array.from(reportsById.values()).filter((r) => r.idempotency_key === idem)
            : []
          res.statusCode = 200
          res.end(JSON.stringify(list))
          return
        }
        if (req.method === 'PATCH') {
          const id = (parsed.searchParams.get('report_id') || '').replace(/^eq\./, '')
          const existing = reportsById.get(id)
          if (!existing) {
            res.statusCode = 200
            res.end(JSON.stringify([]))
            return
          }
          const updated = { ...existing, ...body }
          reportsById.set(id, updated)
          res.statusCode = 200
          res.end(JSON.stringify([updated]))
          return
        }
      }

      if (table === 'moderation_audit_log' && req.method === 'POST') {
        res.statusCode = 201
        res.end('')
        return
      }

      if (table === 'moderation_user_actions' && req.method === 'POST') {
        if (parsed.searchParams.has('on_conflict')) {
          sawActionOnConflict = true
        }
        if (body.idempotency_key) {
          if (userActionKeys.has(body.idempotency_key)) {
            res.statusCode = 409
            res.end(JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint' }))
            return
          }
          userActionKeys.add(body.idempotency_key)
        }
        res.statusCode = 201
        res.end('')
        return
      }

      res.statusCode = 404
      res.end(JSON.stringify({ error: 'Not found' }))
    })

    await new Promise<void>((resolve) => mockPg.listen(0, '127.0.0.1', () => resolve()))
    const pgUrl = `http://127.0.0.1:${(mockPg.address() as any).port}`

    try {
      const reportStore = new PostgresRestModerationReportStore(pgUrl, 'test-key')
      const baseReport = (id: string, caseRef: string, idemKey: string | null) => ({
        reportId: id,
        caseRef,
        reporterUid: 'alice',
        targetUid: 'bob',
        targetId: 'post_1',
        reason: 'spam' as const,
        contextType: 'post' as const,
        contextId: 'post_1',
        evidenceRef: 'post:post_1',
        details: 'spam test',
        reviewStatus: 'pending' as const,
        severity: 'low' as const,
        assignedAdminUid: null,
        idempotencyKey: idemKey as any,
        duplicateOfReportId: null,
        suspiciousFlag: false,
        suspiciousReason: null,
        createdAtIso: '2026-12-26T00:00:00.000Z',
        updatedAtIso: '2026-12-26T00:00:00.000Z',
      })

      // 1. First report with key_A inserts using ?on_conflict=idempotency_key
      const r1 = await reportStore.upsertReport(baseReport('rpt_a1', 'CASE-20261226-AAA00001', 'key_A'))
      assert.equal(r1.ok, true)
      assert.equal(r1.duplicate, false)
      assert.equal(sawReportOnConflict, true)

      // 2. Duplicate report with key_A resolves to the existing report reference
      const r2 = await reportStore.upsertReport(baseReport('rpt_a2', 'CASE-20261226-AAA00002', 'key_A'))
      assert.equal(r2.ok, true)
      assert.equal(r2.duplicate, true)
      assert.equal(r2.stored.reportId, 'rpt_a1')
      assert.equal(r2.stored.caseRef, 'CASE-20261226-AAA00001')

      // 2b. Direct concurrent POST ?on_conflict=idempotency_key also preserves single row
      const raceRes = await fetch(`${pgUrl}/rest/v1/moderation_reports?on_conflict=idempotency_key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=representation' },
        body: JSON.stringify({ report_id: 'rpt_a_race', idempotency_key: 'key_A' }),
      })
      assert.equal(raceRes.status, 201)
      assert.deepEqual(await raceRes.json(), [])
      assert.equal(reportsById.has('rpt_a_race'), false)

      // 3. Distinct key_B creates a distinct report
      const r3 = await reportStore.upsertReport(baseReport('rpt_b1', 'CASE-20261226-BBB00001', 'key_B'))
      assert.equal(r3.ok, true)
      assert.equal(r3.duplicate, false)
      assert.equal(r3.stored.reportId, 'rpt_b1')

      // 4. Multiple NULL idempotency keys remain distinct and do NOT collide
      const n1 = await reportStore.upsertReport(baseReport('rpt_null_1', 'CASE-20261226-NUL00001', null))
      const n2 = await reportStore.upsertReport(baseReport('rpt_null_2', 'CASE-20261226-NUL00002', null))
      assert.equal(n1.duplicate, false)
      assert.equal(n2.duplicate, false)
      assert.equal(reportsById.size, 4)

      // 5. moderation_user_actions POST does NOT use ?on_conflict= and surfaces 409 as CONFLICT
      reportsById.set('rpt_act', {
        report_id: 'rpt_act',
        case_ref: 'CASE-20261226-ACT00001',
        reporter_uid: 'alice',
        target_uid: 'bob',
        target_id: 'post_1',
        reason: 'spam',
        context_type: 'post',
        context_id: 'post_1',
        evidence_ref: 'post:post_1',
        details: 'spam',
        review_status: 'pending',
        severity: 'low',
        version: 1,
        created_at: '2026-12-26T00:00:00.000Z',
        updated_at: '2026-12-26T00:00:00.000Z',
      })
      const adminStore = new PostgresRestAdminModerationStore(pgUrl, 'test-key')
      await adminStore.applyReportMutation({
        reportId: 'rpt_act',
        expectedVersion: 1,
        patch: { reviewStatus: 'resolved', enforcementAction: 'content_removed', resolvedAtIso: '2026-12-26T00:01:00.000Z' },
        audit: {
          reportId: 'rpt_act',
          eventScope: 'enforcement',
          actorUid: 'mod_sr',
          targetUid: 'bob',
          caseRef: 'CASE-20261226-ACT00001',
          action: 'enforcement_requested',
          previousStatus: 'pending',
          newStatus: 'resolved',
          notes: 'test',
          createdAtIso: '2026-12-26T00:01:00.000Z',
        },
        userAction: {
          actionId: 'act_1',
          reportId: 'rpt_act',
          targetUid: 'bob',
          targetType: 'post',
          targetId: 'post_1',
          actionType: 'content_removed',
          reason: 'spam',
          actorUid: 'mod_sr',
          expiresAtIso: null,
          status: 'active',
          enforcementStatus: 'requested',
          idempotencyKey: 'enf_key_1',
          createdAtIso: '2026-12-26T00:01:00.000Z',
        },
      })
      assert.equal(sawActionOnConflict, false)
      await assert.rejects(
        () =>
          adminStore.applyReportMutation({
            reportId: 'rpt_act',
            expectedVersion: 2,
            patch: { reviewStatus: 'resolved' },
            audit: {
              reportId: 'rpt_act',
              eventScope: 'enforcement',
              actorUid: 'mod_sr',
              targetUid: 'bob',
              caseRef: 'CASE-20261226-ACT00001',
              action: 'enforcement_requested',
              previousStatus: 'resolved',
              newStatus: 'resolved',
              notes: 'dup',
              createdAtIso: '2026-12-26T00:02:00.000Z',
            },
            userAction: {
              actionId: 'act_2',
              reportId: 'rpt_act',
              targetUid: 'bob',
              targetType: 'post',
              targetId: 'post_1',
              actionType: 'content_removed',
              reason: 'spam',
              actorUid: 'mod_sr',
              expiresAtIso: null,
              status: 'active',
              enforcementStatus: 'requested',
              idempotencyKey: 'enf_key_1',
              createdAtIso: '2026-12-26T00:02:00.000Z',
            },
          }),
        (err: any) => err?.code === 'CONFLICT' && err?.status === 409
      )
    } finally {
      mockPg.close()
    }

    // 6. Verify Phase 3.5.2 SQL migration safety invariants
    const migSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261226_phase352_reports_idempotency_unique.sql'),
      'utf8'
    )
    assert.ok(migSql.includes('having count(*) > 1'))
    assert.ok(migSql.includes('raise exception'))
    assert.ok(migSql.includes('add constraint moderation_reports_idempotency_key_key'))
    assert.ok(migSql.includes('unique (idempotency_key)'))
    assert.ok(migSql.includes('alter table public.moderation_reports enable row level security'))
    assert.ok(migSql.includes('revoke all on table public.moderation_reports from anon, authenticated'))
    assert.equal(/\b(delete\s+from|truncate|update\s+public\.)\b/i.test(migSql), false)
    assert.equal(/alter\s+table\s+public\.moderation_user_actions/i.test(migSql), false)
  })

  it('36. Phase 3.5.4: verifies frontend Supabase client uses VITE_SUPABASE_URL/VITE_SUPABASE_PUBLISHABLE_KEY without placeholders or secret keys', () => {
    const supaClient = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/supabase.ts'), 'utf8')
    assert.ok(supaClient.includes('VITE_SUPABASE_URL'))
    assert.ok(supaClient.includes('VITE_SUPABASE_PUBLISHABLE_KEY'))
    assert.equal(supaClient.includes('placeholder.supabase.co'), false)
    assert.equal(supaClient.includes('VITE_SUPABASE_ANON_KEY'), false)
    assert.equal(supaClient.includes('SUPABASE_SERVICE_ROLE_KEY'), false)
    assert.equal(supaClient.includes('CREDENTIALS_SERVICE_KEY'), false)
    assert.ok(supaClient.includes('sb_secret_'))

    const mateChat = fs.readFileSync(path.resolve(process.cwd(), 'src/components/MateAIChat.tsx'), 'utf8')
    assert.ok(mateChat.includes('VITE_SUPABASE_PUBLISHABLE_KEY'))
    assert.equal(mateChat.includes('VITE_SUPABASE_ANON_KEY'), false)

    const configToml = fs.readFileSync(path.resolve(process.cwd(), 'supabase/config.toml'), 'utf8')
    assert.ok(configToml.includes('project_id = "krfutpzlxytzizyhumik"'))
  })
})
