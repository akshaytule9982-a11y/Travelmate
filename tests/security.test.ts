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
        if (req.url?.startsWith('/rest/v1/username_credentials')) {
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
})
