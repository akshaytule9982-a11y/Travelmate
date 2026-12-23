import { auth } from './firebase'
import { isFirebaseAccountEligibleForFirestore } from './userSync'

export type SignalingEvent =
  | { type: 'auth:ok'; uid: string }
  | { type: 'auth:refreshed'; uid: string }
  | { type: 'auth:error'; code?: string; error: string }
  | { type: 'signal:error'; code?: string; eventType?: string; error: string }
  | { type: 'presence:state'; onlineUids: string[] }
  | {
      type: 'chat:message'
      fromUid: string
      chatId: string
      messageId: string
      msgType: 'text' | 'call' | 'share'
      text: string
      senderName: string
      senderUsername: string
      senderAvatarUrl?: string
      createdAt: string
    }
  | { type: 'chat:typing'; fromUid: string; chatId: string; isTyping: boolean }
  | { type: 'chat:read'; fromUid: string; chatId: string }
  | {
      type: 'call:offer'
      fromUid: string
      callId: string
      chatId: string
      sdp: string
      mode: 'video' | 'audio'
      callerName: string
      callerUsername: string
      callerAvatarUrl?: string
    }
  | { type: 'call:answer'; fromUid: string; callId: string; chatId: string; sdp: string }
  | {
      type: 'call:ice'
      fromUid: string
      callId: string
      chatId: string
      candidate: string
      sdpMid?: string
      sdpMLineIndex?: number
    }
  | { type: 'call:hangup'; fromUid: string; callId: string; chatId: string }
  | { type: 'call:reject'; fromUid: string; callId: string; chatId: string }
  | { type: 'call:busy'; fromUid: string; callId: string; chatId: string }

type EventListener = (event: SignalingEvent) => void

class RealtimeChatClient {
  private ws: WebSocket | null = null
  private activeUid: string | null = null
  private authenticated = false
  private reconnectTimer: number | null = null
  private pingTimer: number | null = null
  private tokenRefreshTimer: number | null = null
  private backoffMs = 1000
  private intentionallyClosed = false
  private listeners = new Set<EventListener>()
  private onlineUids = new Set<string>()
  private pendingQueue: string[] = []
  private watchedPresenceUids = new Set<string>()

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(ev: SignalingEvent): void {
    this.listeners.forEach((fn) => {
      try {
        fn(ev)
      } catch {}
    })
  }

  isAuthenticated(): boolean {
    return this.authenticated && this.ws?.readyState === WebSocket.OPEN
  }

  getOnlineUids(): Set<string> {
    return new Set(this.onlineUids)
  }

  isUserOnline(uid?: string): boolean {
    return Boolean(uid && this.onlineUids.has(uid))
  }

  connectForCurrentUser(): void {
    const fbUser = auth.currentUser
    if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) {
      this.disconnect()
      return
    }
    if (
      this.activeUid === fbUser.uid &&
      (this.ws?.readyState === WebSocket.OPEN || this.ws?.readyState === WebSocket.CONNECTING)
    ) {
      return
    }

    this.disconnect(false)
    this.intentionallyClosed = false
    this.activeUid = fbUser.uid
    this.openSocket()
  }

  private async refreshSocketAuth(forceRefresh = false): Promise<void> {
    const fbUser = auth.currentUser
    if (!fbUser || this.ws?.readyState !== WebSocket.OPEN) return
    try {
      const idToken = await fbUser.getIdToken(forceRefresh)
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'auth:refresh', idToken }))
      }
    } catch {}
  }

  private openSocket(): void {
    if (typeof window === 'undefined' || this.intentionallyClosed) return
    const fbUser = auth.currentUser
    if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) return

    try {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/chat`)
      this.ws = ws
      this.authenticated = false

      ws.onopen = async () => {
        try {
          const idToken = await fbUser.getIdToken()
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'auth', idToken }))
          }
        } catch {}
      }

      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(String(evt.data || '{}')) as SignalingEvent
          if (!data || typeof data.type !== 'string') return

          if (data.type === 'auth:ok') {
            this.authenticated = true
            this.backoffMs = 1000
            this.startPing()
            this.flushQueue()
            if (this.watchedPresenceUids.size > 0) {
              this.queryPresence(Array.from(this.watchedPresenceUids))
            }
          } else if (data.type === 'auth:refreshed') {
            this.authenticated = true
          } else if (data.type === 'auth:error' && data.code === 'TOKEN_EXPIRED') {
            void this.refreshSocketAuth(true)
          } else if (data.type === 'presence:state') {
            this.onlineUids = new Set(Array.isArray(data.onlineUids) ? data.onlineUids : [])
          }

          this.emit(data)
        } catch {}
      }

      ws.onerror = () => {}

      ws.onclose = () => {
        this.authenticated = false
        this.stopPing()
        if (this.ws === ws) {
          this.ws = null
        }
        if (!this.intentionallyClosed && auth.currentUser) {
          const delay = Math.min(15000, this.backoffMs)
          this.backoffMs = Math.min(15000, this.backoffMs * 1.7)
          if (this.reconnectTimer !== null) {
            window.clearTimeout(this.reconnectTimer)
          }
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null
            this.openSocket()
          }, delay)
        }
      }
    } catch {}
  }

  private startPing(): void {
    this.stopPing()
    this.pingTimer = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'ping' }))
        } catch {}
        if (this.watchedPresenceUids.size > 0 && this.authenticated) {
          this.queryPresence(Array.from(this.watchedPresenceUids))
        }
      }
    }, 22000)
    // Refresh in-memory Firebase ID token on the server socket well before 1-hour expiry
    this.tokenRefreshTimer = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN && this.authenticated) {
        void this.refreshSocketAuth(true)
      }
    }, 45 * 60_000)
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer)
      this.pingTimer = null
    }
    if (this.tokenRefreshTimer !== null) {
      window.clearInterval(this.tokenRefreshTimer)
      this.tokenRefreshTimer = null
    }
  }

  private flushQueue(): void {
    if (!this.authenticated || this.ws?.readyState !== WebSocket.OPEN) return
    const items = this.pendingQueue.splice(0, 20)
    for (const payload of items) {
      try {
        this.ws.send(payload)
      } catch {}
    }
  }

  send(payload: Record<string, unknown>): boolean {
    const serialized = JSON.stringify(payload)
    if (this.authenticated && this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(serialized)
        return true
      } catch {
        return false
      }
    }
    if (this.activeUid) {
      this.pendingQueue.push(serialized)
      if (this.pendingQueue.length > 25) {
        this.pendingQueue.shift()
      }
      this.connectForCurrentUser()
    }
    return false
  }

  queryPresence(uids: string[]): void {
    const clean = uids.filter(Boolean).slice(0, 50)
    clean.forEach((u) => this.watchedPresenceUids.add(u))
    if (clean.length === 0) return
    if (this.authenticated && this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'presence:query', uids: clean }))
      } catch {}
    }
  }

  disconnect(clearState = true): void {
    this.intentionallyClosed = clearState
    this.stopPing()
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.ws) {
      try {
        this.ws.close()
      } catch {}
      this.ws = null
    }
    this.authenticated = false
    if (clearState) {
      this.activeUid = null
      this.onlineUids.clear()
      this.pendingQueue = []
    }
  }
}

export const realtimeChatClient = new RealtimeChatClient()
