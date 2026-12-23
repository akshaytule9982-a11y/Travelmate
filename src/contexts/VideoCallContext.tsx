import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'
import { useAuth } from '../hooks/useAuth'
import { BLUEPRINT_LIMITS, auth, db, waitForFirestoreSubscriptionReady } from '../lib/firebase'
import { isSeedTravelerUid } from '../lib/followList'
import {
  ensureDirectChatThread,
  makeDirectChatId,
  sendChatMessage,
  subscribeChatThreads,
  type ChatPeer,
  type ChatThreadSummary,
} from '../lib/messaging'
import { loadUserProfile } from '../lib/profile'
import { realtimeChatClient } from '../lib/realtimeChatClient'
import { isBlockedBetweenUsers } from '../lib/safety'
import { sanitizeFirestoreDocId } from '../lib/tripBuddies'
import { isFirebaseAccountEligibleForFirestore, sanitizeUsername } from '../lib/userSync'

export type CallMediaMode = 'video' | 'audio'
export type ActiveCallStatus =
  | 'idle'
  | 'calling'
  | 'ringing_remote'
  | 'incoming'
  | 'connecting'
  | 'connected'

export interface ActiveCallSessionState {
  callId: string
  chatId: string
  peer: ChatPeer
  mode: CallMediaMode
  direction: 'outgoing' | 'incoming'
  status: ActiveCallStatus
  startedAtMs: number
  connectedAtMs: number | null
  durationSec: number
  isMuted: boolean
  isCameraOff: boolean
  facingMode: 'user' | 'environment'
  errorMessage: string | null
  hasRemoteVideo: boolean
}

interface IncomingOfferPayload {
  callId: string
  chatId: string
  offerSdp: string
  mode: CallMediaMode
  caller: ChatPeer
}

interface VideoCallContextValue {
  callSession: ActiveCallSessionState | null
  localStream: MediaStream | null
  remoteStream: MediaStream | null
  unreadMessagesCount: number
  chatThreads: ChatThreadSummary[]
  onlineUids: Set<string>
  wsConnected: boolean
  startCall: (peer: ChatPeer, mode: CallMediaMode) => Promise<void>
  acceptIncomingCall: (modeOverride?: CallMediaMode) => Promise<void>
  declineIncomingCall: () => Promise<void>
  endCall: (reason?: 'ended' | 'missed') => Promise<void>
  toggleMute: () => void
  toggleCamera: () => Promise<void>
  switchCamera: () => Promise<void>
  retryMediaPermissions: () => Promise<void>
  queryPeersPresence: (uids: string[]) => void
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
}

const VideoCallContext = createContext<VideoCallContextValue | undefined>(undefined)

function safeOptionalHttpUrl(url?: string): string {
  const val = String(url || '').trim()
  if (!val || val.startsWith('data:') || val.length > BLUEPRINT_LIMITS.urlMax) return ''
  return val
}

function formatCallDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

export function VideoCallProvider({ children }: { children: React.ReactNode }) {
  const { user, firebaseUser } = useAuth()
  const viewerUid = user?.uid || user?.id

  const [viewerInfo, setViewerInfo] = useState<{
    uid: string
    fullName: string
    username: string
    avatarUrl?: string
  }>({
    uid: viewerUid || 'guest',
    fullName: user?.user_metadata?.full_name || user?.displayName || 'Traveler',
    username: user?.email ? user.email.split('@')[0] : 'traveler',
    avatarUrl: user?.user_metadata?.avatar_url || user?.photoURL || undefined,
  })

  const [chatThreads, setChatThreads] = useState<ChatThreadSummary[]>([])
  const [onlineUids, setOnlineUids] = useState<Set<string>>(() => realtimeChatClient.getOnlineUids())
  const [wsConnected, setWsConnected] = useState<boolean>(() => realtimeChatClient.isAuthenticated())

  const [callSession, setCallSession] = useState<ActiveCallSessionState | null>(null)
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null)

  const pcRef = useRef<RTCPeerConnection | null>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const remoteStreamRef = useRef<MediaStream | null>(null)
  const callSessionRef = useRef<ActiveCallSessionState | null>(null)
  const incomingOfferRef = useRef<IncomingOfferPayload | null>(null)
  const pendingRemoteIceRef = useRef<RTCIceCandidateInit[]>([])
  const seenIceKeysRef = useRef<Set<string>>(new Set())
  const callWatchUnsubsRef = useRef<Array<() => void>>([])
  const ringTimeoutRef = useRef<number | null>(null)
  const durationTimerRef = useRef<number | null>(null)
  const appliedRemoteAnswerRef = useRef(false)
  const acceptingCallRef = useRef(false)

  useEffect(() => {
    callSessionRef.current = callSession
  }, [callSession])

  useEffect(() => {
    let active = true
    loadUserProfile(
      user ? { id: user.id, email: user.email, user_metadata: user.user_metadata } : undefined
    ).then(({ profile }) => {
      if (!active) return
      setViewerInfo({
        uid: viewerUid || profile.id || 'guest',
        fullName: profile.full_name || 'Traveler',
        username: profile.username || 'traveler',
        avatarUrl: profile.avatar_url || undefined,
      })
    })
    return () => {
      active = false
    }
  }, [user, viewerUid])

  // Subscribe to threads globally for unread badge & Home header indicator
  useEffect(() => {
    const unsub = subscribeChatThreads(viewerUid, (threads) => {
      setChatThreads(threads)
      const uids = threads.map((t) => t.peer.uid).filter((u) => !isSeedTravelerUid(u))
      if (uids.length > 0) {
        realtimeChatClient.queryPresence(uids)
      }
    })
    return unsub
  }, [viewerUid])

  // Keep WebSocket bridge authenticated with verified Firebase user
  useEffect(() => {
    if (firebaseUser && isFirebaseAccountEligibleForFirestore(firebaseUser)) {
      realtimeChatClient.connectForCurrentUser()
    } else {
      realtimeChatClient.disconnect()
      setWsConnected(false)
      setOnlineUids(new Set())
    }
  }, [firebaseUser, viewerUid])

  const unreadMessagesCount = useMemo(
    () => chatThreads.reduce((acc, t) => acc + (t.unreadCount > 0 ? 1 : 0), 0),
    [chatThreads]
  )

  const clearCallWatchers = useCallback(() => {
    callWatchUnsubsRef.current.forEach((fn) => {
      try {
        fn()
      } catch {}
    })
    callWatchUnsubsRef.current = []
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current)
      ringTimeoutRef.current = null
    }
    if (durationTimerRef.current !== null) {
      window.clearInterval(durationTimerRef.current)
      durationTimerRef.current = null
    }
  }, [])

  const cleanupCallMedia = useCallback(() => {
    clearCallWatchers()
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null
        pcRef.current.ontrack = null
        pcRef.current.onconnectionstatechange = null
        pcRef.current.close()
      } catch {}
      pcRef.current = null
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop()
        } catch {}
      })
      localStreamRef.current = null
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop()
        } catch {}
      })
      remoteStreamRef.current = null
    }
    pendingRemoteIceRef.current = []
    seenIceKeysRef.current.clear()
    incomingOfferRef.current = null
    appliedRemoteAnswerRef.current = false
    acceptingCallRef.current = false
    callSessionRef.current = null
    setLocalStream(null)
    setRemoteStream(null)
    setCallSession(null)
  }, [clearCallWatchers])

  const addIceCandidateSafely = useCallback(async (init: RTCIceCandidateInit) => {
    const key = `${init.candidate || ''}|${init.sdpMid || ''}|${init.sdpMLineIndex ?? ''}`
    if (!init.candidate || seenIceKeysRef.current.has(key)) return
    seenIceKeysRef.current.add(key)

    const pc = pcRef.current
    if (pc && pc.remoteDescription) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(init))
      } catch {}
    } else {
      pendingRemoteIceRef.current.push(init)
    }
  }, [])

  const flushPendingRemoteIce = useCallback(async () => {
    const pc = pcRef.current
    if (!pc || !pc.remoteDescription) return
    const queued = pendingRemoteIceRef.current.splice(0, 60)
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand))
      } catch {}
    }
  }, [])

  const startDurationTimer = useCallback(() => {
    if (durationTimerRef.current !== null) return
    const connectedAt = Date.now()
    setCallSession((curr) =>
      curr
        ? {
            ...curr,
            status: 'connected',
            connectedAtMs: curr.connectedAtMs || connectedAt,
            errorMessage: null,
          }
        : null
    )
    durationTimerRef.current = window.setInterval(() => {
      setCallSession((curr) => {
        if (!curr || curr.status !== 'connected' || !curr.connectedAtMs) return curr
        return {
          ...curr,
          durationSec: Math.max(0, Math.floor((Date.now() - curr.connectedAtMs) / 1000)),
        }
      })
    }, 1000)
  }, [])

  const updateFirestoreCallDoc = useCallback(
    async (callId: string, fields: Record<string, unknown>) => {
      const fbUser = auth.currentUser
      if (
        !fbUser ||
        !isFirebaseAccountEligibleForFirestore(fbUser) ||
        !BLUEPRINT_LIMITS.idPattern.test(callId)
      ) {
        return
      }
      try {
        await updateDoc(doc(db, 'calls', callId), {
          ...fields,
          updatedAt: serverTimestamp(),
        })
      } catch {}
    },
    []
  )

  const recordCallHistoryMessage = useCallback(
    async (
      session: ActiveCallSessionState,
      outcome: 'completed' | 'missed' | 'declined'
    ) => {
      if (session.direction === 'incoming' && outcome === 'completed') {
        // Avoid duplicate call log entry when both peers disconnect; caller logs completed calls
        return
      }
      const modeLabel = session.mode === 'video' ? 'Video call' : 'Voice call'
      let text = modeLabel
      if (outcome === 'completed' && session.durationSec > 0) {
        text = `${modeLabel} · ${formatCallDuration(session.durationSec)}`
      } else if (outcome === 'declined') {
        text = `${modeLabel} declined`
      } else if (outcome === 'missed') {
        text = `Missed ${modeLabel.toLowerCase()}`
      } else {
        text = `${modeLabel} ended`
      }
      await sendChatMessage(viewerInfo, session.peer, {
        text,
        msgType: 'call',
        callMode: session.mode,
        callStatus: outcome,
        callDurationSec: session.durationSec,
      })
    },
    [viewerInfo]
  )

  const endCall = useCallback(
    async (reason: 'ended' | 'missed' = 'ended') => {
      const active = callSessionRef.current
      if (!active) {
        cleanupCallMedia()
        return
      }
      if (!isSeedTravelerUid(active.peer.uid)) {
        realtimeChatClient.send({
          type: 'call:hangup',
          targetUid: active.peer.uid,
          callId: active.callId,
          chatId: active.chatId,
        })
        await updateFirestoreCallDoc(active.callId, {
          status: reason === 'missed' ? 'missed' : 'ended',
        })
      }
      const logOutcome: 'completed' | 'missed' =
        active.connectedAtMs !== null ? 'completed' : 'missed'
      cleanupCallMedia()
      if (active.status !== 'incoming') {
        await recordCallHistoryMessage(active, logOutcome)
      }
    },
    [cleanupCallMedia, recordCallHistoryMessage, updateFirestoreCallDoc]
  )

  const declineIncomingCall = useCallback(async () => {
    const active = callSessionRef.current
    if (!active) {
      cleanupCallMedia()
      return
    }
    if (!isSeedTravelerUid(active.peer.uid)) {
      realtimeChatClient.send({
        type: 'call:reject',
        targetUid: active.peer.uid,
        callId: active.callId,
        chatId: active.chatId,
      })
      await updateFirestoreCallDoc(active.callId, { status: 'declined' })
    }
    cleanupCallMedia()
  }, [cleanupCallMedia, updateFirestoreCallDoc])

  const acquireUserMedia = useCallback(
    async (mode: CallMediaMode, facingMode: 'user' | 'environment'): Promise<{ stream: MediaStream | null; actualMode: CallMediaMode; warning: string | null }> => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        return {
          stream: null,
          actualMode: mode,
          warning: 'Camera and microphone access requires a secure browser context.',
        }
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: mode === 'video' ? { facingMode } : false,
        })
        return { stream, actualMode: mode, warning: null }
      } catch (err: any) {
        if (mode === 'video') {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
            return {
              stream: audioOnly,
              actualMode: 'audio',
              warning: 'Camera unavailable — continuing with voice audio.',
            }
          } catch {}
        }
        const msg =
          err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
            ? 'Camera/microphone permission was denied. Allow access in browser settings and retry.'
            : 'No microphone or camera detected on this device.'
        return { stream: null, actualMode: mode, warning: msg }
      }
    },
    []
  )

  const createConfiguredPeerConnection = useCallback(
    (callId: string, chatId: string, peerUid: string, direction: 'outgoing' | 'incoming') => {
      const pc = new RTCPeerConnection(RTC_CONFIG)
      const remote = new MediaStream()
      remoteStreamRef.current = remote
      setRemoteStream(remote)

      pc.ontrack = (evt) => {
        const inbound = evt.streams?.[0]
        if (inbound) {
          inbound.getTracks().forEach((track) => {
            if (!remote.getTracks().some((t) => t.id === track.id)) {
              remote.addTrack(track)
            }
            if (track.kind === 'video') {
              setCallSession((curr) => (curr ? { ...curr, hasRemoteVideo: true } : null))
            }
          })
        } else if (evt.track) {
          remote.addTrack(evt.track)
          if (evt.track.kind === 'video') {
            setCallSession((curr) => (curr ? { ...curr, hasRemoteVideo: true } : null))
          }
        }
        setRemoteStream(new MediaStream(remote.getTracks()))
        startDurationTimer()
      }

      pc.onicecandidate = (evt) => {
        if (!evt.candidate) return
        const candJson = evt.candidate.toJSON()
        if (!candJson.candidate || isSeedTravelerUid(peerUid)) return

        realtimeChatClient.send({
          type: 'call:ice',
          targetUid: peerUid,
          callId,
          chatId,
          candidate: candJson.candidate,
          sdpMid: candJson.sdpMid ?? undefined,
          sdpMLineIndex: candJson.sdpMLineIndex ?? undefined,
        })

        const fbUser = auth.currentUser
        if (
          fbUser &&
          isFirebaseAccountEligibleForFirestore(fbUser) &&
          BLUEPRINT_LIMITS.idPattern.test(callId)
        ) {
          const candId = sanitizeFirestoreDocId(
            `ice_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
          )
          const subCol = direction === 'outgoing' ? 'callerCandidates' : 'calleeCandidates'
          const iceDoc: Record<string, unknown> = {
            id: candId,
            senderUid: fbUser.uid,
            candidate: candJson.candidate.slice(0, 4000),
            createdAt: serverTimestamp(),
          }
          if (typeof candJson.sdpMid === 'string') {
            iceDoc.sdpMid = candJson.sdpMid.slice(0, 64)
          }
          if (typeof candJson.sdpMLineIndex === 'number') {
            iceDoc.sdpMLineIndex = candJson.sdpMLineIndex
          }
          void setDoc(doc(db, 'calls', callId, subCol, candId), iceDoc).catch(() => {})
        }
      }

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          startDurationTimer()
        } else if (pc.connectionState === 'failed') {
          setCallSession((curr) =>
            curr
              ? { ...curr, errorMessage: 'Connection dropped. Check your internet and try again.' }
              : null
          )
        }
      }

      pcRef.current = pc
      return pc
    },
    [startDurationTimer]
  )

  const attachCallSessionFirestoreWatchers = useCallback(
    (callId: string, direction: 'outgoing' | 'incoming') => {
      const fbUser = auth.currentUser
      if (
        !fbUser ||
        !isFirebaseAccountEligibleForFirestore(fbUser) ||
        !BLUEPRINT_LIMITS.idPattern.test(callId)
      ) {
        return
      }

      const unsubCallDoc = onSnapshot(doc(db, 'calls', callId), (snap) => {
        if (!snap.exists()) return
        const data = snap.data() as Record<string, any>
        const remoteStatus = String(data.status || '')

        if (
          remoteStatus === 'ended' ||
          remoteStatus === 'declined' ||
          remoteStatus === 'missed'
        ) {
          const current = callSessionRef.current
          if (current && current.callId === callId) {
            const logOutcome: 'completed' | 'declined' | 'missed' =
              remoteStatus === 'declined'
                ? 'declined'
                : current.connectedAtMs !== null
                ? 'completed'
                : 'missed'
            cleanupCallMedia()
            if (current.direction === 'outgoing') {
              void recordCallHistoryMessage(current, logOutcome)
            }
          }
          return
        }

        if (
          direction === 'outgoing' &&
          typeof data.answerSdp === 'string' &&
          data.answerSdp &&
          !appliedRemoteAnswerRef.current &&
          pcRef.current
        ) {
          appliedRemoteAnswerRef.current = true
          void (async () => {
            try {
              await pcRef.current?.setRemoteDescription(
                new RTCSessionDescription({ type: 'answer', sdp: data.answerSdp })
              )
              setCallSession((curr) =>
                curr && curr.callId === callId ? { ...curr, status: 'connecting' } : curr
              )
              await flushPendingRemoteIce()
            } catch {}
          })()
        }
      })

      const remoteIceSubCol = direction === 'outgoing' ? 'calleeCandidates' : 'callerCandidates'
      const unsubIce = onSnapshot(
        collection(db, 'calls', callId, remoteIceSubCol),
        (snap) => {
          snap.docChanges().forEach((change) => {
            if (change.type === 'added') {
              const d = change.doc.data()
              if (typeof d.candidate === 'string') {
                void addIceCandidateSafely({
                  candidate: d.candidate,
                  sdpMid: typeof d.sdpMid === 'string' ? d.sdpMid : null,
                  sdpMLineIndex: typeof d.sdpMLineIndex === 'number' ? d.sdpMLineIndex : null,
                })
              }
            }
          })
        }
      )

      callWatchUnsubsRef.current.push(unsubCallDoc, unsubIce)
    },
    [addIceCandidateSafely, cleanupCallMedia, flushPendingRemoteIce, recordCallHistoryMessage]
  )

  const startCall = useCallback(
    async (peer: ChatPeer, mode: CallMediaMode) => {
      if (callSessionRef.current) return
      const effectiveViewerUid = sanitizeFirestoreDocId(viewerInfo.uid || 'guest', 'guest')
      const peerUid = sanitizeFirestoreDocId(peer.uid, 'traveler')
      if (!isSeedTravelerUid(peerUid) && (await isBlockedBetweenUsers(peerUid))) {
        return
      }
      const thread = await ensureDirectChatThread(viewerInfo, peer)
      const chatId = thread.id
      const callId = sanitizeFirestoreDocId(
        `call_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
      )

      const initialSession: ActiveCallSessionState = {
        callId,
        chatId,
        peer: { ...peer, uid: peerUid },
        mode,
        direction: 'outgoing',
        status: 'calling',
        startedAtMs: Date.now(),
        connectedAtMs: null,
        durationSec: 0,
        isMuted: false,
        isCameraOff: mode !== 'video',
        facingMode: 'user',
        errorMessage: null,
        hasRemoteVideo: false,
      }
      callSessionRef.current = initialSession
      setCallSession(initialSession)

      const media = await acquireUserMedia(mode, 'user')
      if (!callSessionRef.current || callSessionRef.current.callId !== callId) {
        media.stream?.getTracks().forEach((t) => t.stop())
        return
      }

      if (media.stream) {
        localStreamRef.current = media.stream
        setLocalStream(media.stream)
      }

      if (isSeedTravelerUid(peerUid)) {
        setCallSession((curr) =>
          curr
            ? {
                ...curr,
                mode: media.actualMode,
                isCameraOff: media.actualMode !== 'video',
                status: 'ringing_remote',
                errorMessage:
                  media.warning ||
                  `${peer.fullName} is a featured travel profile. Sign in & add active TravelMate friends for live two-way WebRTC video calls.`,
              }
            : null
        )
        return
      }

      const fbUser = auth.currentUser
      if (!fbUser || !isFirebaseAccountEligibleForFirestore(fbUser)) {
        setCallSession((curr) =>
          curr
            ? {
                ...curr,
                mode: media.actualMode,
                isCameraOff: media.actualMode !== 'video',
                errorMessage: 'Sign in with a verified TravelMate account to place live calls.',
              }
            : null
        )
        return
      }

      try {
        const pc = createConfiguredPeerConnection(callId, chatId, peerUid, 'outgoing')
        if (media.stream) {
          media.stream.getTracks().forEach((track) => {
            pc.addTrack(track, media.stream!)
          })
        } else {
          // Ensure offer still negotiates receive audio/video even if sender lacks camera
          pc.addTransceiver('audio', { direction: 'recvonly' })
          if (mode === 'video') {
            pc.addTransceiver('video', { direction: 'recvonly' })
          }
        }

        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)

        const offerSdp = String(offer.sdp || '')
        if (offerSdp.length < 10 || offerSdp.length > 24000) {
          throw new Error('Unable to initialize a valid call offer.')
        }
        const callerAvatar = safeOptionalHttpUrl(viewerInfo.avatarUrl)
        const calleeAvatar = safeOptionalHttpUrl(peer.avatarUrl)

        setCallSession((curr) =>
          curr
            ? {
                ...curr,
                mode: media.actualMode,
                isCameraOff: media.actualMode !== 'video',
                status: 'ringing_remote',
                errorMessage: media.warning,
              }
            : null
        )

        const callDoc: Record<string, unknown> = {
          id: callId,
          chatId,
          callerUid: fbUser.uid,
          callerName: (viewerInfo.fullName || 'Traveler').trim().slice(0, 80) || 'Traveler',
          callerUsername: sanitizeUsername(viewerInfo.username, fbUser.uid),
          calleeUid: peerUid,
          calleeName: (peer.fullName || 'Traveler').trim().slice(0, 80) || 'Traveler',
          calleeUsername: sanitizeUsername(peer.username, peerUid),
          mode: media.actualMode,
          status: 'ringing',
          offerSdp,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
        if (callerAvatar) callDoc.callerAvatarUrl = callerAvatar
        if (calleeAvatar) callDoc.calleeAvatarUrl = calleeAvatar

        // Persist the authoritative call session before sending call:offer so
        // server-side call participation verification succeeds without racing.
        await setDoc(doc(db, 'calls', callId), callDoc)

        realtimeChatClient.send({
          type: 'call:offer',
          targetUid: peerUid,
          callId,
          chatId,
          sdp: offerSdp,
          mode: media.actualMode,
          callerName: viewerInfo.fullName,
          callerUsername: sanitizeUsername(viewerInfo.username, effectiveViewerUid),
          callerAvatarUrl: callerAvatar,
        })

        attachCallSessionFirestoreWatchers(callId, 'outgoing')

        ringTimeoutRef.current = window.setTimeout(() => {
          const current = callSessionRef.current
          if (current && current.callId === callId && current.connectedAtMs === null) {
            void endCall('missed')
          }
        }, 42000)
      } catch (err: any) {
        setCallSession((curr) =>
          curr
            ? {
                ...curr,
                errorMessage: err?.message || 'Unable to connect video call right now.',
              }
            : null
        )
      }
    },
    [
      acquireUserMedia,
      attachCallSessionFirestoreWatchers,
      createConfiguredPeerConnection,
      endCall,
      viewerInfo,
    ]
  )

  const acceptIncomingCall = useCallback(
    async (modeOverride?: CallMediaMode) => {
      if (acceptingCallRef.current) return
      const active = callSessionRef.current
      const offer = incomingOfferRef.current
      if (!active || !offer || active.callId !== offer.callId) return
      acceptingCallRef.current = true

      const chosenMode = modeOverride || active.mode
      setCallSession((curr) =>
        curr
          ? { ...curr, mode: chosenMode, status: 'connecting', errorMessage: null }
          : null
      )

      const media = await acquireUserMedia(chosenMode, 'user')
      if (!callSessionRef.current || callSessionRef.current.callId !== offer.callId) {
        acceptingCallRef.current = false
        media.stream?.getTracks().forEach((t) => t.stop())
        return
      }
      if (media.stream) {
        localStreamRef.current = media.stream
        setLocalStream(media.stream)
      }

      try {
        const pc = createConfiguredPeerConnection(
          offer.callId,
          offer.chatId,
          offer.caller.uid,
          'incoming'
        )

        if (media.stream) {
          media.stream.getTracks().forEach((track) => {
            pc.addTrack(track, media.stream!)
          })
        }

        await pc.setRemoteDescription(
          new RTCSessionDescription({ type: 'offer', sdp: offer.offerSdp })
        )
        await flushPendingRemoteIce()

        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        const answerSdp = String(answer.sdp || '')
        if (answerSdp.length < 10 || answerSdp.length > 24000) {
          throw new Error('Unable to generate a valid call answer.')
        }

        setCallSession((curr) =>
          curr
            ? {
                ...curr,
                mode: media.actualMode,
                isCameraOff: media.actualMode !== 'video',
                errorMessage: media.warning,
              }
            : null
        )

        realtimeChatClient.send({
          type: 'call:answer',
          targetUid: offer.caller.uid,
          callId: offer.callId,
          chatId: offer.chatId,
          sdp: answerSdp,
        })

        await updateFirestoreCallDoc(offer.callId, {
          status: 'active',
          answerSdp,
        })

        attachCallSessionFirestoreWatchers(offer.callId, 'incoming')
      } catch (err: any) {
        acceptingCallRef.current = false
        setCallSession((curr) =>
          curr
            ? {
                ...curr,
                errorMessage: err?.message || 'Failed to answer call.',
              }
            : null
        )
      }
    },
    [
      acquireUserMedia,
      attachCallSessionFirestoreWatchers,
      createConfiguredPeerConnection,
      flushPendingRemoteIce,
      updateFirestoreCallDoc,
    ]
  )

  const handleIncomingOffer = useCallback((payload: IncomingOfferPayload) => {
    const existing = callSessionRef.current
    if (existing) {
      if (existing.callId !== payload.callId) {
        realtimeChatClient.send({
          type: 'call:busy',
          targetUid: payload.caller.uid,
          callId: payload.callId,
          chatId: payload.chatId,
        })
      }
      return
    }
    incomingOfferRef.current = payload
    pendingRemoteIceRef.current = []
    seenIceKeysRef.current.clear()
    const incomingSession: ActiveCallSessionState = {
      callId: payload.callId,
      chatId: payload.chatId,
      peer: payload.caller,
      mode: payload.mode,
      direction: 'incoming',
      status: 'incoming',
      startedAtMs: Date.now(),
      connectedAtMs: null,
      durationSec: 0,
      isMuted: false,
      isCameraOff: payload.mode !== 'video',
      facingMode: 'user',
      errorMessage: null,
      hasRemoteVideo: false,
    }
    callSessionRef.current = incomingSession
    setCallSession(incomingSession)
  }, [])

  // Subscribe to WebSocket signaling events
  useEffect(() => {
    const unsub = realtimeChatClient.subscribe((ev) => {
      if (ev.type === 'auth:ok') {
        setWsConnected(true)
      } else if (ev.type === 'auth:error') {
        setWsConnected(false)
      } else if (ev.type === 'presence:state') {
        setOnlineUids(new Set(ev.onlineUids))
      } else if (ev.type === 'call:offer') {
        handleIncomingOffer({
          callId: ev.callId,
          chatId: ev.chatId || makeDirectChatId(viewerUid || 'me', ev.fromUid),
          offerSdp: ev.sdp,
          mode: ev.mode,
          caller: {
            uid: ev.fromUid,
            fullName: ev.callerName,
            username: ev.callerUsername,
            avatarUrl: ev.callerAvatarUrl || undefined,
          },
        })
      } else if (ev.type === 'call:answer') {
        const active = callSessionRef.current
        if (
          active &&
          active.callId === ev.callId &&
          active.direction === 'outgoing' &&
          !appliedRemoteAnswerRef.current &&
          pcRef.current
        ) {
          appliedRemoteAnswerRef.current = true
          void (async () => {
            try {
              await pcRef.current?.setRemoteDescription(
                new RTCSessionDescription({ type: 'answer', sdp: ev.sdp })
              )
              setCallSession((curr) =>
                curr && curr.callId === ev.callId ? { ...curr, status: 'connecting' } : curr
              )
              await flushPendingRemoteIce()
            } catch {}
          })()
        }
      } else if (ev.type === 'call:ice') {
        const active = callSessionRef.current
        if (active && active.callId === ev.callId) {
          void addIceCandidateSafely({
            candidate: ev.candidate,
            sdpMid: ev.sdpMid ?? null,
            sdpMLineIndex: typeof ev.sdpMLineIndex === 'number' ? ev.sdpMLineIndex : null,
          })
        }
      } else if (
        ev.type === 'call:hangup' ||
        ev.type === 'call:reject' ||
        ev.type === 'call:busy'
      ) {
        const active = callSessionRef.current
        if (active && active.callId === ev.callId) {
          const outcome: 'completed' | 'declined' | 'missed' =
            ev.type === 'call:reject' || ev.type === 'call:busy'
              ? 'declined'
              : active.connectedAtMs !== null
              ? 'completed'
              : 'missed'
          cleanupCallMedia()
          if (active.direction === 'outgoing') {
            void recordCallHistoryMessage(active, outcome)
          }
        }
      }
    })
    return unsub
  }, [
    addIceCandidateSafely,
    cleanupCallMedia,
    flushPendingRemoteIce,
    handleIncomingOffer,
    recordCallHistoryMessage,
    viewerUid,
  ])

  // Also watch Firestore incoming ringing calls for verified accounts
  useEffect(() => {
    const fbUser = auth.currentUser
    if (
      !viewerUid ||
      !fbUser ||
      fbUser.uid !== viewerUid ||
      !isFirebaseAccountEligibleForFirestore(fbUser) ||
      !BLUEPRINT_LIMITS.idPattern.test(viewerUid)
    ) {
      return
    }

    let cancelled = false
    let unsub: (() => void) | null = null

    void waitForFirestoreSubscriptionReady(viewerUid, () => cancelled).then((ready) => {
      if (!ready || cancelled) return
      const q = query(
        collection(db, 'calls'),
        where('calleeUid', '==', viewerUid),
        limit(10)
      )
      unsub = onSnapshot(
        q,
        (snap) => {
          snap.docs.forEach((d) => {
            const data = d.data() as Record<string, any>
            if (data.status !== 'ringing' || typeof data.offerSdp !== 'string' || !data.offerSdp) {
              return
            }
            const createdMs =
              typeof data.createdAt?.toMillis === 'function' ? data.createdAt.toMillis() : Date.now()
            if (Date.now() - createdMs > 60000) return

            handleIncomingOffer({
              callId: String(data.id || d.id),
              chatId: String(data.chatId || makeDirectChatId(viewerUid, String(data.callerUid))),
              offerSdp: data.offerSdp,
              mode: data.mode === 'audio' ? 'audio' : 'video',
              caller: {
                uid: String(data.callerUid || ''),
                fullName: String(data.callerName || 'Traveler'),
                username: String(data.callerUsername || 'traveler'),
                avatarUrl:
                  typeof data.callerAvatarUrl === 'string' && data.callerAvatarUrl
                    ? data.callerAvatarUrl
                    : undefined,
              },
            })
          })
        },
        () => {}
      )
    })

    return () => {
      cancelled = true
      if (unsub) unsub()
    }
  }, [firebaseUser, handleIncomingOffer, viewerUid])

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current
    setCallSession((curr) => {
      if (!curr) return null
      const nextMuted = !curr.isMuted
      if (stream) {
        stream.getAudioTracks().forEach((t) => {
          t.enabled = !nextMuted
        })
      }
      return { ...curr, isMuted: nextMuted }
    })
  }, [])

  const toggleCamera = useCallback(async () => {
    const active = callSessionRef.current
    if (!active) return
    const stream = localStreamRef.current
    const videoTracks = stream?.getVideoTracks() || []

    if (videoTracks.length > 0) {
      const nextOff = !active.isCameraOff
      videoTracks.forEach((t) => {
        t.enabled = !nextOff
      })
      setCallSession((curr) => (curr ? { ...curr, isCameraOff: nextOff } : null))
      return
    }

    // If started as audio-only, try turning on camera cleanly
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: active.facingMode },
      })
      const camTrack = camStream.getVideoTracks()[0]
      if (camTrack) {
        const merged = stream || new MediaStream()
        merged.addTrack(camTrack)
        localStreamRef.current = merged
        setLocalStream(new MediaStream(merged.getTracks()))
        const pc = pcRef.current
        if (pc) {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video')
          if (sender) {
            await sender.replaceTrack(camTrack)
          } else {
            pc.addTrack(camTrack, merged)
          }
        }
        setCallSession((curr) =>
          curr ? { ...curr, mode: 'video', isCameraOff: false, errorMessage: null } : null
        )
      }
    } catch {
      setCallSession((curr) =>
        curr ? { ...curr, errorMessage: 'Camera is unavailable on this device.' } : null
      )
    }
  }, [])

  const switchCamera = useCallback(async () => {
    const active = callSessionRef.current
    if (!active || active.isCameraOff) return
    const nextFacing: 'user' | 'environment' =
      active.facingMode === 'user' ? 'environment' : 'user'
    try {
      const newCamStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
      })
      const newTrack = newCamStream.getVideoTracks()[0]
      if (!newTrack) return
      const existing = localStreamRef.current
      if (existing) {
        existing.getVideoTracks().forEach((old) => {
          existing.removeTrack(old)
          old.stop()
        })
        existing.addTrack(newTrack)
        setLocalStream(new MediaStream(existing.getTracks()))
      }
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'video')
      if (sender) {
        await sender.replaceTrack(newTrack)
      }
      setCallSession((curr) => (curr ? { ...curr, facingMode: nextFacing } : null))
    } catch {}
  }, [])

  const retryMediaPermissions = useCallback(async () => {
    const active = callSessionRef.current
    if (!active) return
    const media = await acquireUserMedia(active.mode, active.facingMode)
    if (media.stream) {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop())
      }
      localStreamRef.current = media.stream
      setLocalStream(media.stream)
      const pc = pcRef.current
      if (pc) {
        media.stream.getTracks().forEach((track) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === track.kind)
          if (sender) {
            void sender.replaceTrack(track)
          } else {
            pc.addTrack(track, media.stream!)
          }
        })
      }
    }
    setCallSession((curr) =>
      curr
        ? {
            ...curr,
            mode: media.actualMode,
            isCameraOff: media.actualMode !== 'video',
            errorMessage: media.warning,
          }
        : null
    )
  }, [acquireUserMedia])

  const queryPeersPresence = useCallback((uids: string[]) => {
    const realUids = uids.filter((u) => !isSeedTravelerUid(u))
    if (realUids.length > 0) {
      realtimeChatClient.queryPresence(realUids)
    }
  }, [])

  useEffect(() => {
    return () => {
      cleanupCallMedia()
    }
  }, [cleanupCallMedia])

  return (
    <VideoCallContext.Provider
      value={{
        callSession,
        localStream,
        remoteStream,
        unreadMessagesCount,
        chatThreads,
        onlineUids,
        wsConnected,
        startCall,
        acceptIncomingCall,
        declineIncomingCall,
        endCall,
        toggleMute,
        toggleCamera,
        switchCamera,
        retryMediaPermissions,
        queryPeersPresence,
      }}
    >
      {children}
    </VideoCallContext.Provider>
  )
}

export function useVideoCall() {
  const ctx = useContext(VideoCallContext)
  if (!ctx) {
    throw new Error('useVideoCall must be used inside VideoCallProvider')
  }
  return ctx
}
