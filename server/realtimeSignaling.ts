import type http from 'http'
import { WebSocketServer, type WebSocket } from 'ws'
import {
  AuthVerificationError,
  consumeLiveTicket,
  verifyFirebaseIdToken,
  type VerifiedAuthUser,
} from './firebaseAuth.ts'
import {
  getSignalingAuthzProvider,
  invalidateCallAuthzCache,
  isValidWebRtcSdp,
  type CallSignalingEventType,
} from './firestoreAuthz.ts'
import { consumeRateLimit, RATE_LIMIT_POLICIES } from './rateLimit.ts'

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/
const DISALLOWED_QUERY_AUTH_PARAMS = new Set([
  'token',
  'idtoken',
  'id_token',
  'ticket',
  'auth',
  'access_token',
  'authorization',
  'key',
])

const AUTH_TIMEOUT_MS = 10_000
const MAX_SOCKETS_PER_IP = 15
const MAX_CHAT_SOCKETS_PER_USER = Math.max(
  1,
  Math.min(20, Number(process.env.MAX_CHAT_SOCKETS_PER_USER) || 8)
)
const MAX_LIVE_SOCKETS_PER_USER = Math.max(
  1,
  Math.min(10, Number(process.env.MAX_LIVE_SOCKETS_PER_USER) || 2)
)
const DEFAULT_MAX_LIVE_SESSION_DURATION_MS = Math.max(
  60_000,
  Math.min(60 * 60_000, Number(process.env.MAX_LIVE_SESSION_DURATION_MS) || 15 * 60_000)
)
const DEFAULT_TRUST_PROXY_HOPS = Math.max(
  0,
  Math.min(5, Number.isFinite(Number(process.env.TRUST_PROXY_HOPS)) ? Number(process.env.TRUST_PROXY_HOPS) : 1)
)

/**
 * Resolves client IP without trusting attacker-spoofable leftmost X-Forwarded-For entries.
 * Selects the rightmost Nth hop added by trusted reverse proxies (default: 1).
 */
export function resolveTrustedClientIp(
  req: http.IncomingMessage,
  trustProxyHops = DEFAULT_TRUST_PROXY_HOPS
): string {
  const socketIp = String(req.socket?.remoteAddress || '').trim()
  if (trustProxyHops <= 0) {
    return (socketIp || 'unknown').slice(0, 128)
  }
  const rawHeader = req.headers['x-forwarded-for']
  const headerStr = Array.isArray(rawHeader)
    ? rawHeader.join(',')
    : typeof rawHeader === 'string'
      ? rawHeader
      : ''
  if (headerStr) {
    const hops = headerStr
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    if (hops.length > 0) {
      const idx = Math.max(0, hops.length - trustProxyHops)
      return hops[idx].slice(0, 128)
    }
  }
  return (socketIp || 'unknown').slice(0, 128)
}

export interface LiveSessionContext {
  user: VerifiedAuthUser
  checkMessageQuota: () => Promise<boolean>
}

interface ChatSocketMeta {
  ws: WebSocket
  uid: string | null
  idToken: string
  expiresAtSec: number
  lastPingAt: number
}

interface LiveSocketMeta {
  ws: WebSocket
  uid: string | null
  authenticated: boolean
  lastPingAt: number
}

export type LiveConnectionHandler = (
  clientWs: WebSocket,
  context: LiveSessionContext
) => void | Promise<void>

export function attachWebSocketUpgradeBridge(
  server: http.Server,
  onLiveConnection: LiveConnectionHandler,
  options?: { maxLiveSessionDurationMs?: number; trustProxyHops?: number }
): void {
  const maxLiveSessionDurationMs =
    options?.maxLiveSessionDurationMs ?? DEFAULT_MAX_LIVE_SESSION_DURATION_MS
  const trustProxyHops = options?.trustProxyHops ?? DEFAULT_TRUST_PROXY_HOPS

  const wssLive = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 })
  const wssChat = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 })

  const chatSocketsByUid = new Map<string, Set<WebSocket>>()
  const liveSocketsByUid = new Map<string, Set<WebSocket>>()
  const socketsCountByIp = new Map<string, number>()

  const getClientIp = (req: http.IncomingMessage): string =>
    resolveTrustedClientIp(req, trustProxyHops)

  const acquireIpSlot = (ip: string): boolean => {
    const curr = socketsCountByIp.get(ip) || 0
    if (curr >= MAX_SOCKETS_PER_IP) return false
    socketsCountByIp.set(ip, curr + 1)
    return true
  }

  const releaseIpSlot = (ip: string) => {
    const curr = socketsCountByIp.get(ip) || 0
    if (curr <= 1) socketsCountByIp.delete(ip)
    else socketsCountByIp.set(ip, curr - 1)
  }

  const safeSend = (ws: WebSocket, payload: unknown) => {
    try {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify(payload))
      }
    } catch {}
  }

  const sendToUid = (targetUid: string, payload: unknown) => {
    const set = chatSocketsByUid.get(targetUid)
    if (!set || set.size === 0) return false
    let delivered = false
    for (const sock of set) {
      if (sock.readyState === 1) {
        safeSend(sock, payload)
        delivered = true
      }
    }
    return delivered
  }

  const registerSocket = (map: Map<string, Set<WebSocket>>, uid: string, ws: WebSocket) => {
    let set = map.get(uid)
    if (!set) {
      set = new Set<WebSocket>()
      map.set(uid, set)
    }
    set.add(ws)
  }

  const unregisterSocket = (map: Map<string, Set<WebSocket>>, uid: string, ws: WebSocket) => {
    const set = map.get(uid)
    if (!set) return
    set.delete(ws)
    if (set.size === 0) {
      map.delete(uid)
    }
  }

  const hasQueryStringAuth = (reqUrl: URL): boolean => {
    for (const key of reqUrl.searchParams.keys()) {
      if (DISALLOWED_QUERY_AUTH_PARAMS.has(key.toLowerCase())) {
        return true
      }
    }
    return false
  }

  wssLive.on('error', (err) => {
    console.warn('Live WebSocketServer notice:', err?.message || 'error')
  })
  wssChat.on('error', (err) => {
    console.warn('Chat WebSocketServer notice:', err?.message || 'error')
  })

  // --- Authenticated /live Gemini Voice WebSocket ---
  wssLive.on('connection', (clientWs) => {
    const meta: LiveSocketMeta = {
      ws: clientWs,
      uid: null,
      authenticated: false,
      lastPingAt: Date.now(),
    }
    let authInFlight = false
    let cleanupDone = false
    let sessionDurationTimer: NodeJS.Timeout | null = null

    const cleanupLive = () => {
      if (cleanupDone) return
      cleanupDone = true
      clearTimeout(authTimeout)
      if (sessionDurationTimer) {
        clearTimeout(sessionDurationTimer)
        sessionDurationTimer = null
      }
      if (meta.uid) {
        unregisterSocket(liveSocketsByUid, meta.uid, clientWs)
      }
    }

    clientWs.on('error', () => {
      cleanupLive()
    })

    const authTimeout = setTimeout(() => {
      if (!meta.authenticated && (clientWs.readyState === 0 || clientWs.readyState === 1)) {
        safeSend(clientWs, {
          type: 'auth:error',
          code: 'TOKEN_MISSING',
          error: 'Authentication required before starting live voice.',
        })
        try {
          clientWs.close(4001, 'Auth timeout')
        } catch {}
      }
    }, AUTH_TIMEOUT_MS)

    const onPreAuthMessage = async (raw: Buffer | ArrayBuffer | Buffer[]) => {
      if (meta.authenticated) return
      try {
        const parsed = JSON.parse(raw.toString())
        if (!parsed || typeof parsed !== 'object') {
          safeSend(clientWs, { type: 'auth:error', code: 'INVALID_PAYLOAD', error: 'Invalid auth payload.' })
          clientWs.close(4001, 'Invalid auth payload')
          return
        }

        if (parsed.type === 'ping') {
          meta.lastPingAt = Date.now()
          safeSend(clientWs, { type: 'pong', ts: meta.lastPingAt })
          return
        }

        if (parsed.type !== 'auth') {
          safeSend(clientWs, {
            type: 'auth:error',
            code: 'TOKEN_MISSING',
            error: 'Authenticate before sending live voice messages.',
          })
          clientWs.close(4001, 'Authentication required')
          return
        }

        if (authInFlight) return
        authInFlight = true

        let verifiedUser: VerifiedAuthUser | null = null
        if (
          (parsed.ticket !== undefined && typeof parsed.ticket !== 'string') ||
          (parsed.idToken !== undefined && typeof parsed.idToken !== 'string')
        ) {
          safeSend(clientWs, {
            type: 'auth:error',
            code: 'INVALID_PAYLOAD',
            error: 'Invalid authentication credential format.',
          })
          clientWs.close(4001, 'Invalid auth payload')
          return
        }
        const rawTicket = typeof parsed.ticket === 'string' ? parsed.ticket.trim() : ''
        const rawIdToken = typeof parsed.idToken === 'string' ? parsed.idToken.trim() : ''

        if (rawTicket) {
          verifiedUser = consumeLiveTicket(rawTicket)
          if (!verifiedUser) {
            safeSend(clientWs, {
              type: 'auth:error',
              code: 'TOKEN_INVALID',
              error: 'Live session ticket is invalid or expired.',
            })
            clientWs.close(4001, 'Invalid ticket')
            return
          }
        } else if (rawIdToken) {
          try {
            verifiedUser = await verifyFirebaseIdToken(rawIdToken)
          } catch (err) {
            const code = err instanceof AuthVerificationError ? err.code : 'TOKEN_INVALID'
            const message =
              err instanceof AuthVerificationError
                ? err.message
                : 'Invalid or expired authentication token.'
            safeSend(clientWs, { type: 'auth:error', code, error: message })
            clientWs.close(4001, 'Auth failed')
            return
          }
        } else {
          safeSend(clientWs, {
            type: 'auth:error',
            code: 'TOKEN_MISSING',
            error: 'Live authentication credential is required.',
          })
          clientWs.close(4001, 'Auth required')
          return
        }

        if (!verifiedUser.isVerifiedAccount) {
          safeSend(clientWs, {
            type: 'auth:error',
            code: 'ACCOUNT_UNVERIFIED',
            error: 'A verified account is required for live voice.',
          })
          clientWs.close(4003, 'Account not verified')
          return
        }

        // Connection might have closed while verifying asynchronously
        if (cleanupDone || clientWs.readyState !== 1) return

        // Enforce per-user concurrent live connection limit
        const activeLiveCount = liveSocketsByUid.get(verifiedUser.uid)?.size || 0
        if (activeLiveCount >= MAX_LIVE_SOCKETS_PER_USER) {
          safeSend(clientWs, {
            type: 'auth:error',
            code: 'CONNECTION_LIMIT',
            error: `Maximum ${MAX_LIVE_SOCKETS_PER_USER} concurrent live voice sessions reached.`,
          })
          clientWs.close(4008, 'Connection limit exceeded')
          return
        }

        // Enforce per-user hourly live session usage limit
        const sessionQuota = await consumeRateLimit(
          RATE_LIMIT_POLICIES.liveSessionsPerHour(),
          verifiedUser.uid
        )
        if (!sessionQuota.allowed) {
          safeSend(clientWs, {
            type: 'auth:error',
            code: 'RATE_LIMITED',
            error: `Live voice session limit reached. Please wait ${sessionQuota.retryAfterSec}s.`,
          })
          clientWs.close(4008, 'Session quota exceeded')
          return
        }

        // Re-check close race after await
        if (cleanupDone || clientWs.readyState !== 1) return

        clearTimeout(authTimeout)
        meta.authenticated = true
        meta.uid = verifiedUser.uid
        registerSocket(liveSocketsByUid, verifiedUser.uid, clientWs)

        // Bound maximum live session lifetime so stale sessions always release resources.
        sessionDurationTimer = setTimeout(() => {
          safeSend(clientWs, {
            type: 'auth:error',
            code: 'SESSION_EXPIRED',
            error: 'Maximum live voice session duration reached. Please reconnect.',
          })
          try {
            clientWs.close(4008, 'Max session duration reached')
          } catch {}
        }, maxLiveSessionDurationMs)

        // Detach pre-auth listener before handing socket to live session handler
        clientWs.removeListener('message', onPreAuthMessage)

        // Keep UID association clean, never expose token downstream in live handler
        const sanitizedUser: VerifiedAuthUser = { ...verifiedUser, idToken: '' }
        safeSend(clientWs, { type: 'auth:ok', uid: verifiedUser.uid })

        const checkMessageQuota = async (): Promise<boolean> => {
          const msgQuota = await consumeRateLimit(
            RATE_LIMIT_POLICIES.liveMessagesPerMin(),
            verifiedUser!.uid
          )
          if (!msgQuota.allowed) {
            safeSend(clientWs, {
              type: 'error',
              code: 'RATE_LIMITED',
              error: `Live voice message rate limit reached. Wait ${msgQuota.retryAfterSec}s.`,
            })
            return false
          }
          return true
        }

        void Promise.resolve(
          onLiveConnection(clientWs, {
            user: sanitizedUser,
            checkMessageQuota,
          })
        ).catch(() => {
          safeSend(clientWs, { error: 'Unable to start live voice session.' })
          try {
            clientWs.close(1011, 'Live init error')
          } catch {}
        })
      } catch {
        safeSend(clientWs, {
          type: 'auth:error',
          code: 'INVALID_PAYLOAD',
          error: 'Invalid authentication frame.',
        })
        try {
          clientWs.close(4001, 'Invalid auth frame')
        } catch {}
      }
    }

    clientWs.on('message', onPreAuthMessage)
    clientWs.on('close', cleanupLive)
  })

  // --- Authenticated & Authorized /ws/chat + WebRTC Signaling ---
  wssChat.on('connection', (clientWs) => {
    const meta: ChatSocketMeta = {
      ws: clientWs,
      uid: null,
      idToken: '',
      expiresAtSec: 0,
      lastPingAt: Date.now(),
    }

    const cleanupChat = () => {
      clearTimeout(authTimeout)
      if (meta.uid) {
        unregisterSocket(chatSocketsByUid, meta.uid, clientWs)
      }
      meta.idToken = ''
    }

    clientWs.on('error', () => {
      cleanupChat()
    })

    const authTimeout = setTimeout(() => {
      if (!meta.uid && (clientWs.readyState === 0 || clientWs.readyState === 1)) {
        safeSend(clientWs, {
          type: 'auth:error',
          code: 'TOKEN_MISSING',
          error: 'Authentication required',
        })
        try {
          clientWs.close(4001, 'Auth timeout')
        } catch {}
      }
    }, AUTH_TIMEOUT_MS)

    const isTokenActive = (): boolean => {
      if (!meta.uid || !meta.idToken) return false
      const nowSec = Math.floor(Date.now() / 1000)
      return meta.expiresAtSec > nowSec - 5
    }

    clientWs.on('message', async (raw) => {
      try {
        const parsed = JSON.parse(raw.toString())
        if (!parsed || typeof parsed !== 'object') return

        const msgType = String(parsed.type || '')

        if (msgType === 'ping') {
          meta.lastPingAt = Date.now()
          safeSend(clientWs, { type: 'pong', ts: meta.lastPingAt })
          return
        }

        if (msgType === 'auth' || msgType === 'auth:refresh') {
          const token = typeof parsed.idToken === 'string' ? parsed.idToken.trim() : ''
          let verified: VerifiedAuthUser
          try {
            verified = await verifyFirebaseIdToken(token)
          } catch (err) {
            const code = err instanceof AuthVerificationError ? err.code : 'TOKEN_INVALID'
            const message =
              err instanceof AuthVerificationError
                ? err.message
                : 'Verified account required for real-time signaling'
            safeSend(clientWs, { type: 'auth:error', code, error: message })
            if (msgType === 'auth' && !meta.uid) {
              try {
                clientWs.close(4001, 'Auth failed')
              } catch {}
            }
            return
          }

          if (!verified.isVerifiedAccount) {
            safeSend(clientWs, {
              type: 'auth:error',
              code: 'ACCOUNT_UNVERIFIED',
              error: 'Verified account required for real-time signaling',
            })
            if (msgType === 'auth' && !meta.uid) {
              try {
                clientWs.close(4003, 'Account not verified')
              } catch {}
            }
            return
          }

          const currentSet = chatSocketsByUid.get(verified.uid)
          const alreadyRegistered = currentSet?.has(clientWs) ?? false
          if (!alreadyRegistered && (currentSet?.size || 0) >= MAX_CHAT_SOCKETS_PER_USER) {
            safeSend(clientWs, {
              type: 'auth:error',
              code: 'CONNECTION_LIMIT',
              error: 'Maximum active messaging connections reached.',
            })
            try {
              clientWs.close(4008, 'Connection limit exceeded')
            } catch {}
            return
          }

          if (meta.uid && meta.uid !== verified.uid) {
            unregisterSocket(chatSocketsByUid, meta.uid, clientWs)
          }
          meta.uid = verified.uid
          meta.idToken = token
          meta.expiresAtSec = verified.expiresAtSec
          registerSocket(chatSocketsByUid, verified.uid, clientWs)
          clearTimeout(authTimeout)
          safeSend(clientWs, {
            type: msgType === 'auth:refresh' ? 'auth:refreshed' : 'auth:ok',
            uid: verified.uid,
          })
          return
        }

        if (!meta.uid) {
          safeSend(clientWs, {
            type: 'auth:error',
            code: 'TOKEN_MISSING',
            error: 'Authenticate first',
          })
          return
        }

        if (!isTokenActive()) {
          safeSend(clientWs, {
            type: 'auth:error',
            code: 'TOKEN_EXPIRED',
            error: 'Session token expired. Please re-authenticate.',
          })
          return
        }

        // Per-user signaling event rate limit
        const eventQuota = await consumeRateLimit(
          RATE_LIMIT_POLICIES.chatEventsPerMin(),
          meta.uid
        )
        if (!eventQuota.allowed) {
          safeSend(clientWs, {
            type: 'signal:error',
            code: 'RATE_LIMITED',
            eventType: msgType,
            error: `Too many signaling events. Please wait ${eventQuota.retryAfterSec}s.`,
          })
          return
        }

        if (msgType === 'presence:query') {
          const requestedUids: string[] = Array.isArray(parsed.uids)
            ? parsed.uids
                .map((u: unknown) => String(u))
                .filter((u: string) => SAFE_ID_REGEX.test(u))
                .slice(0, 50)
            : []
          const onlineUids = requestedUids.filter(
            (u: string) => (chatSocketsByUid.get(u)?.size || 0) > 0
          )
          safeSend(clientWs, { type: 'presence:state', onlineUids })
          return
        }

        const targetUid = typeof parsed.targetUid === 'string' ? parsed.targetUid.trim() : ''
        if (!SAFE_ID_REGEX.test(targetUid) || targetUid === meta.uid) {
          safeSend(clientWs, {
            type: 'signal:error',
            code: 'INVALID_PAYLOAD',
            eventType: msgType,
            error: 'Invalid target user.',
          })
          return
        }

        const authz = getSignalingAuthzProvider()

        if (msgType === 'chat:message' || msgType === 'chat:typing' || msgType === 'chat:read') {
          const chatId = typeof parsed.chatId === 'string' ? parsed.chatId.trim() : ''
          if (!SAFE_ID_REGEX.test(chatId)) {
            safeSend(clientWs, {
              type: 'signal:error',
              code: 'INVALID_PAYLOAD',
              eventType: msgType,
              error: 'Invalid conversation identifier.',
            })
            return
          }

          const membership = await authz.verifyChatMembership({
            chatId,
            senderUid: meta.uid,
            targetUid,
            idToken: meta.idToken,
          })
          if (!membership.allowed) {
            safeSend(clientWs, {
              type: 'signal:error',
              code: membership.code || 'FORBIDDEN',
              eventType: msgType,
              error: membership.reason || 'Not authorized for this conversation.',
            })
            return
          }

          if (msgType === 'chat:message') {
            const messageId = typeof parsed.messageId === 'string' ? parsed.messageId.trim() : ''
            const text = typeof parsed.text === 'string' ? parsed.text.trim().slice(0, 1500) : ''
            if (!SAFE_ID_REGEX.test(messageId) || !text) {
              safeSend(clientWs, {
                type: 'signal:error',
                code: 'INVALID_PAYLOAD',
                eventType: msgType,
                error: 'Valid messageId and non-empty text are required.',
              })
              return
            }
            sendToUid(targetUid, {
              type: 'chat:message',
              fromUid: meta.uid,
              chatId,
              messageId,
              msgType: parsed.msgType === 'call' || parsed.msgType === 'share' ? parsed.msgType : 'text',
              text,
              senderName: typeof parsed.senderName === 'string' ? parsed.senderName.slice(0, 80) : 'Traveler',
              senderUsername:
                typeof parsed.senderUsername === 'string' ? parsed.senderUsername.slice(0, 40) : 'traveler',
              senderAvatarUrl:
                typeof parsed.senderAvatarUrl === 'string' && !parsed.senderAvatarUrl.startsWith('data:')
                  ? parsed.senderAvatarUrl.slice(0, 2048)
                  : '',
              createdAt: new Date().toISOString(),
            })
            return
          }

          if (msgType === 'chat:typing') {
            sendToUid(targetUid, {
              type: 'chat:typing',
              fromUid: meta.uid,
              chatId,
              isTyping: Boolean(parsed.isTyping),
            })
            return
          }

          if (msgType === 'chat:read') {
            sendToUid(targetUid, {
              type: 'chat:read',
              fromUid: meta.uid,
              chatId,
            })
            return
          }
        }

        if (
          msgType === 'call:offer' ||
          msgType === 'call:answer' ||
          msgType === 'call:ice' ||
          msgType === 'call:hangup' ||
          msgType === 'call:reject' ||
          msgType === 'call:busy'
        ) {
          const callId = typeof parsed.callId === 'string' ? parsed.callId.trim() : ''
          const chatId = typeof parsed.chatId === 'string' ? parsed.chatId.trim() : ''
          if (!SAFE_ID_REGEX.test(callId) || (chatId && !SAFE_ID_REGEX.test(chatId))) {
            safeSend(clientWs, {
              type: 'signal:error',
              code: 'INVALID_PAYLOAD',
              eventType: msgType,
              error: 'Invalid call or conversation identifier.',
            })
            return
          }

          const participation = await authz.verifyCallParticipation({
            callId,
            chatId: chatId || undefined,
            eventType: msgType as CallSignalingEventType,
            senderUid: meta.uid,
            targetUid,
            idToken: meta.idToken,
          })
          if (!participation.allowed) {
            safeSend(clientWs, {
              type: 'signal:error',
              code: participation.code || 'FORBIDDEN',
              eventType: msgType,
              error: participation.reason || 'Not authorized for this call session.',
            })
            return
          }

          const basePayload: Record<string, unknown> = {
            type: msgType,
            fromUid: meta.uid,
            callId,
            chatId,
          }

          if (msgType === 'call:offer') {
            if (!isValidWebRtcSdp(parsed.sdp)) {
              safeSend(clientWs, {
                type: 'signal:error',
                code: 'INVALID_PAYLOAD',
                eventType: msgType,
                error: 'A valid WebRTC offer SDP (max 24,000 bytes) is required.',
              })
              return
            }
            basePayload.sdp = parsed.sdp
            basePayload.mode = parsed.mode === 'audio' ? 'audio' : 'video'
            basePayload.callerName =
              typeof parsed.callerName === 'string' ? parsed.callerName.slice(0, 80) : 'Traveler'
            basePayload.callerUsername =
              typeof parsed.callerUsername === 'string' ? parsed.callerUsername.slice(0, 40) : 'traveler'
            basePayload.callerAvatarUrl =
              typeof parsed.callerAvatarUrl === 'string' && !parsed.callerAvatarUrl.startsWith('data:')
                ? parsed.callerAvatarUrl.slice(0, 2048)
                : ''
          } else if (msgType === 'call:answer') {
            if (!isValidWebRtcSdp(parsed.sdp)) {
              safeSend(clientWs, {
                type: 'signal:error',
                code: 'INVALID_PAYLOAD',
                eventType: msgType,
                error: 'A valid WebRTC answer SDP (max 24,000 bytes) is required.',
              })
              return
            }
            basePayload.sdp = parsed.sdp
          } else if (msgType === 'call:ice') {
            const candidate = typeof parsed.candidate === 'string' ? parsed.candidate.slice(0, 4000) : ''
            if (!candidate) return
            basePayload.candidate = candidate
            if (typeof parsed.sdpMid === 'string') {
              basePayload.sdpMid = parsed.sdpMid.slice(0, 64)
            }
            if (typeof parsed.sdpMLineIndex === 'number' && Number.isFinite(parsed.sdpMLineIndex)) {
              basePayload.sdpMLineIndex = parsed.sdpMLineIndex
            }
          }

          sendToUid(targetUid, basePayload)
          if (
            msgType === 'call:answer' ||
            msgType === 'call:reject' ||
            msgType === 'call:busy' ||
            msgType === 'call:hangup'
          ) {
            invalidateCallAuthzCache(callId)
          }
        }
      } catch {
        safeSend(clientWs, {
          type: 'signal:error',
          code: 'INVALID_PAYLOAD',
          error: 'Malformed signaling message.',
        })
      }
    })

    clientWs.on('close', cleanupChat)
  })

  server.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', 'http://localhost')
      if (reqUrl.pathname !== '/live' && reqUrl.pathname !== '/ws/chat') {
        socket.destroy()
        return
      }
      // Strictly reject insecure query-string tokens/tickets
      if (hasQueryStringAuth(reqUrl)) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n')
        socket.destroy()
        return
      }
      const ip = getClientIp(request)
      if (!acquireIpSlot(ip)) {
        socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n')
        socket.destroy()
        return
      }
      const targetServer = reqUrl.pathname === '/live' ? wssLive : wssChat
      targetServer.handleUpgrade(request, socket, head, (ws) => {
        ws.once('close', () => releaseIpSlot(ip))
        targetServer.emit('connection', ws, request)
      })
    } catch {
      socket.destroy()
    }
  })
}
