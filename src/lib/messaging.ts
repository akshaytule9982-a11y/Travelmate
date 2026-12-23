import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore'
import { DESTINATION_COVERS } from './destinationCovers'
import { BLUEPRINT_LIMITS, auth, db, waitForFirestoreSubscriptionReady } from './firebase'
import {
  getStarterDiscoverTravelers,
  isSeedTravelerUid,
  loadLocalFollowState,
} from './followList'
import { realtimeChatClient } from './realtimeChatClient'
import { isBlockedBetweenUsers } from './safety'
import { loadLocalFriendsList } from './sharedFeed'
import { sanitizeFirestoreDocId, searchTravelMateAccounts } from './tripBuddies'
import {
  ensureUserFirestoreDocs,
  isFirebaseAccountEligibleForFirestore,
  isOfflineError,
  sanitizeUsername,
  waitForUserSync,
} from './userSync'

export interface ChatPeer {
  uid: string
  fullName: string
  username: string
  avatarUrl?: string
  location?: string
  relationship?: 'friend' | 'following' | 'traveler'
  isSeedAccount?: boolean
}

export interface ChatThreadSummary {
  id: string
  peer: ChatPeer
  participantUids: [string, string]
  lastMessageText: string
  lastMessageType: 'text' | 'call' | 'share'
  lastSenderUid: string
  lastMessageAtIso: string
  unreadCount: number
  isRemoteSynced: boolean
}

export interface ChatMessageItem {
  id: string
  chatId: string
  senderUid: string
  senderName: string
  senderUsername: string
  senderAvatarUrl?: string
  msgType: 'text' | 'call' | 'share'
  text: string
  callMode?: 'video' | 'audio'
  callStatus?: 'started' | 'completed' | 'missed' | 'declined'
  callDurationSec?: number
  shareTitle?: string
  shareRoute?: string
  createdAtIso: string
}

const LOCAL_THREADS_PREFIX = 'travelmate_chats_threads_v1_'
const LOCAL_MSGS_PREFIX = 'travelmate_chats_messages_v1_'

function safeOptionalHttpUrl(url?: string): string {
  const val = String(url || '').trim()
  if (!val || val.startsWith('data:') || val.length > BLUEPRINT_LIMITS.urlMax) return ''
  return val
}

function timestampToIso(val: unknown): string {
  if (!val) return new Date().toISOString()
  if (typeof val === 'string') return val
  if (typeof (val as Timestamp)?.toDate === 'function') {
    return (val as Timestamp).toDate().toISOString()
  }
  return new Date().toISOString()
}

function stableShortHash(str: string): string {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

export function makeDirectChatId(uidA: string, uidB: string): string {
  const a = sanitizeFirestoreDocId(uidA, 'usera')
  const b = sanitizeFirestoreDocId(uidB, 'userb')
  const [first, second] = a <= b ? [a, b] : [b, a]
  const raw = `chat_${first}_${second}`
  if (raw.length <= BLUEPRINT_LIMITS.idMax && BLUEPRINT_LIMITS.idPattern.test(raw)) {
    return raw
  }
  return sanitizeFirestoreDocId(
    `chat_${first.slice(0, 40)}_${second.slice(0, 40)}_${stableShortHash(`${first}:${second}`)}`,
    'chat_thread'
  )
}

function getThreadsStorageKey(viewerUid?: string): string {
  return `${LOCAL_THREADS_PREFIX}${sanitizeFirestoreDocId(viewerUid || 'guest', 'guest')}`
}

function getMessagesStorageKey(viewerUid: string | undefined, chatId: string): string {
  return `${LOCAL_MSGS_PREFIX}${sanitizeFirestoreDocId(viewerUid || 'guest', 'guest')}_${sanitizeFirestoreDocId(chatId)}`
}

export function readLocalChatThreads(viewerUid?: string): ChatThreadSummary[] {
  try {
    const raw = localStorage.getItem(getThreadsStorageKey(viewerUid))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeLocalChatThreads(viewerUid: string | undefined, threads: ChatThreadSummary[]): void {
  try {
    localStorage.setItem(getThreadsStorageKey(viewerUid), JSON.stringify(threads.slice(0, 80)))
  } catch {}
  window.dispatchEvent(new Event('travelmate_chat_updated'))
}

export function readLocalChatMessages(viewerUid: string | undefined, chatId: string): ChatMessageItem[] {
  try {
    const raw = localStorage.getItem(getMessagesStorageKey(viewerUid, chatId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeLocalChatMessages(
  viewerUid: string | undefined,
  chatId: string,
  messages: ChatMessageItem[]
): void {
  try {
    localStorage.setItem(
      getMessagesStorageKey(viewerUid, chatId),
      JSON.stringify(messages.slice(-150))
    )
  } catch {}
  window.dispatchEvent(new Event('travelmate_chat_updated'))
}

function upsertLocalThread(viewerUid: string | undefined, thread: ChatThreadSummary): void {
  const existing = readLocalChatThreads(viewerUid)
  const filtered = existing.filter((t) => t.id !== thread.id)
  const next = [thread, ...filtered].sort(
    (a, b) => new Date(b.lastMessageAtIso).getTime() - new Date(a.lastMessageAtIso).getTime()
  )
  writeLocalChatThreads(viewerUid, next)
}

function mapFirestoreChatDoc(
  id: string,
  data: Record<string, any>,
  viewerUid: string
): ChatThreadSummary | null {
  const p1Uid = String(data.p1Uid || '')
  const p2Uid = String(data.p2Uid || '')
  if (!p1Uid || !p2Uid) return null
  const isViewerP1 = p1Uid === viewerUid
  const peerUid = isViewerP1 ? p2Uid : p1Uid
  const peer: ChatPeer = {
    uid: peerUid,
    fullName: String(isViewerP1 ? data.p2Name : data.p1Name) || 'Traveler',
    username: String(isViewerP1 ? data.p2Username : data.p1Username) || 'traveler',
    avatarUrl:
      typeof (isViewerP1 ? data.p2AvatarUrl : data.p1AvatarUrl) === 'string' &&
      (isViewerP1 ? data.p2AvatarUrl : data.p1AvatarUrl)
        ? String(isViewerP1 ? data.p2AvatarUrl : data.p1AvatarUrl)
        : undefined,
    isSeedAccount: isSeedTravelerUid(peerUid),
  }
  const unreadBy = Array.isArray(data.unreadBy) ? data.unreadBy.map(String) : []

  return {
    id: String(data.id || id),
    peer,
    participantUids: [p1Uid, p2Uid],
    lastMessageText: String(data.lastMessageText || ''),
    lastMessageType:
      data.lastMessageType === 'call' || data.lastMessageType === 'share'
        ? data.lastMessageType
        : 'text',
    lastSenderUid: String(data.lastSenderUid || ''),
    lastMessageAtIso: timestampToIso(data.lastMessageAt || data.updatedAt),
    unreadCount: unreadBy.includes(viewerUid) ? 1 : 0,
    isRemoteSynced: true,
  }
}

function mapFirestoreMessageDoc(id: string, data: Record<string, any>): ChatMessageItem {
  return {
    id: String(data.id || id),
    chatId: String(data.chatId || ''),
    senderUid: String(data.senderUid || ''),
    senderName: String(data.senderName || 'Traveler'),
    senderUsername: String(data.senderUsername || 'traveler'),
    senderAvatarUrl:
      typeof data.senderAvatarUrl === 'string' && data.senderAvatarUrl
        ? data.senderAvatarUrl
        : undefined,
    msgType:
      data.msgType === 'call' || data.msgType === 'share' ? data.msgType : 'text',
    text: String(data.text || ''),
    callMode:
      data.callMode === 'audio' || data.callMode === 'video' ? data.callMode : undefined,
    callStatus:
      data.callStatus === 'started' ||
      data.callStatus === 'completed' ||
      data.callStatus === 'missed' ||
      data.callStatus === 'declined'
        ? data.callStatus
        : undefined,
    callDurationSec: typeof data.callDurationSec === 'number' ? data.callDurationSec : undefined,
    shareTitle: typeof data.shareTitle === 'string' ? data.shareTitle : undefined,
    shareRoute: typeof data.shareRoute === 'string' ? data.shareRoute : undefined,
    createdAtIso: timestampToIso(data.createdAt),
  }
}

export function subscribeChatThreads(
  viewerUid: string | undefined,
  onUpdate: (threads: ChatThreadSummary[]) => void
): () => void {
  const effectiveUid = viewerUid || 'guest'
  let remoteThreads: ChatThreadSummary[] = []

  const emitMerged = () => {
    const localThreads = readLocalChatThreads(effectiveUid)
    const map = new Map<string, ChatThreadSummary>()
    for (const t of localThreads) {
      map.set(t.id, t)
    }
    for (const r of remoteThreads) {
      map.set(r.id, r)
    }
    const merged = Array.from(map.values()).sort(
      (a, b) => new Date(b.lastMessageAtIso).getTime() - new Date(a.lastMessageAtIso).getTime()
    )
    onUpdate(merged)
  }

  emitMerged()

  const onLocalEvent = () => emitMerged()
  window.addEventListener('travelmate_chat_updated', onLocalEvent)

  const fbUser = auth.currentUser
  let cancelled = false
  let unsubFirestore: (() => void) | null = null

  if (
    viewerUid &&
    fbUser &&
    fbUser.uid === viewerUid &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(viewerUid)
  ) {
    void waitForFirestoreSubscriptionReady(viewerUid, () => cancelled).then((ready) => {
      if (!ready || cancelled) return
      try {
        const q = query(
          collection(db, 'chats'),
          where('participantUids', 'array-contains', viewerUid),
          limit(50)
        )
        unsubFirestore = onSnapshot(
          q,
          (snap) => {
            remoteThreads = snap.docs
              .map((d) => mapFirestoreChatDoc(d.id, d.data() as Record<string, any>, viewerUid))
              .filter((x): x is ChatThreadSummary => Boolean(x))
            emitMerged()
          },
          (err) => {
            if (!isOfflineError(err)) {
              console.warn('Chat thread subscription notice:', err)
            }
          }
        )
      } catch {}
    })
  }

  return () => {
    cancelled = true
    window.removeEventListener('travelmate_chat_updated', onLocalEvent)
    if (unsubFirestore) unsubFirestore()
  }
}

export function subscribeChatMessages(
  chatId: string,
  viewerUid: string | undefined,
  onUpdate: (messages: ChatMessageItem[]) => void
): () => void {
  const effectiveUid = viewerUid || 'guest'
  let remoteMessages: ChatMessageItem[] = []

  const emitMerged = () => {
    const localMessages = readLocalChatMessages(effectiveUid, chatId)
    const map = new Map<string, ChatMessageItem>()
    for (const m of localMessages) map.set(m.id, m)
    for (const m of remoteMessages) map.set(m.id, m)
    const sorted = Array.from(map.values()).sort(
      (a, b) => new Date(a.createdAtIso).getTime() - new Date(b.createdAtIso).getTime()
    )
    onUpdate(sorted)
  }

  emitMerged()

  const onLocalEvent = () => emitMerged()
  window.addEventListener('travelmate_chat_updated', onLocalEvent)

  const unsubWs = realtimeChatClient.subscribe((ev) => {
    if (ev.type === 'chat:message' && ev.chatId === chatId) {
      const existing = readLocalChatMessages(effectiveUid, chatId)
      if (!existing.some((m) => m.id === ev.messageId)) {
        writeLocalChatMessages(effectiveUid, chatId, [
          ...existing,
          {
            id: ev.messageId,
            chatId: ev.chatId,
            senderUid: ev.fromUid,
            senderName: ev.senderName,
            senderUsername: ev.senderUsername,
            senderAvatarUrl: ev.senderAvatarUrl || undefined,
            msgType: ev.msgType,
            text: ev.text,
            createdAtIso: ev.createdAt,
          },
        ])
      }
    }
  })

  const fbUser = auth.currentUser
  let cancelled = false
  let unsubFirestore: (() => void) | null = null

  if (
    viewerUid &&
    fbUser &&
    fbUser.uid === viewerUid &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(chatId)
  ) {
    void waitForFirestoreSubscriptionReady(viewerUid, () => cancelled).then((ready) => {
      if (!ready || cancelled) return
      try {
        const q = query(
          collection(db, 'chats', chatId, 'messages'),
          orderBy('createdAt', 'asc'),
          limit(120)
        )
        unsubFirestore = onSnapshot(
          q,
          (snap) => {
            remoteMessages = snap.docs.map((d) =>
              mapFirestoreMessageDoc(d.id, d.data() as Record<string, any>)
            )
            emitMerged()
          },
          () => {
            // Chat thread may not exist on Firestore yet until first message
          }
        )
      } catch {}
    })
  }

  return () => {
    cancelled = true
    window.removeEventListener('travelmate_chat_updated', onLocalEvent)
    unsubWs()
    if (unsubFirestore) unsubFirestore()
  }
}

export async function ensureDirectChatThread(
  viewer: { uid: string; fullName: string; username: string; avatarUrl?: string },
  peer: ChatPeer
): Promise<ChatThreadSummary> {
  const viewerUid = sanitizeFirestoreDocId(viewer.uid || 'guest', 'guest')
  const peerUid = sanitizeFirestoreDocId(peer.uid, 'traveler')
  const chatId = makeDirectChatId(viewerUid, peerUid)
  const existingLocal = readLocalChatThreads(viewerUid).find((t) => t.id === chatId)

  const sortedPair: [string, string] = viewerUid <= peerUid ? [viewerUid, peerUid] : [peerUid, viewerUid]
  const p1IsViewer = sortedPair[0] === viewerUid

  const viewerName = (viewer.fullName || 'Traveler').trim().slice(0, BLUEPRINT_LIMITS.fullNameMax) || 'Traveler'
  const viewerHandle = sanitizeUsername(viewer.username || viewerName, viewerUid)
  const viewerAvatar = safeOptionalHttpUrl(viewer.avatarUrl)

  const peerName = (peer.fullName || 'Traveler').trim().slice(0, BLUEPRINT_LIMITS.fullNameMax) || 'Traveler'
  const peerHandle = sanitizeUsername(peer.username || peerName, peerUid)
  const peerAvatar = safeOptionalHttpUrl(peer.avatarUrl)

  const fbUser = auth.currentUser
  const canTryFirestore =
    Boolean(fbUser) &&
    fbUser!.uid === viewerUid &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    !isSeedTravelerUid(peerUid) &&
    BLUEPRINT_LIMITS.idPattern.test(viewerUid) &&
    BLUEPRINT_LIMITS.idPattern.test(peerUid) &&
    viewerUid !== peerUid

  if (canTryFirestore) {
    try {
      await ensureUserFirestoreDocs(fbUser!)
      await waitForUserSync(fbUser!.uid)
      const chatRef = doc(db, 'chats', chatId)
      const snap = await getDoc(chatRef)
      if (snap.exists()) {
        const mapped = mapFirestoreChatDoc(snap.id, snap.data() as Record<string, any>, viewerUid)
        if (mapped) return mapped
      } else {
        const payload: Record<string, unknown> = {
          id: chatId,
          participantUids: sortedPair,
          p1Uid: sortedPair[0],
          p1Name: p1IsViewer ? viewerName : peerName,
          p1Username: p1IsViewer ? viewerHandle : peerHandle,
          p2Uid: sortedPair[1],
          p2Name: p1IsViewer ? peerName : viewerName,
          p2Username: p1IsViewer ? peerHandle : viewerHandle,
          lastMessageText: '',
          lastMessageType: 'text',
          lastSenderUid: '',
          lastMessageAt: serverTimestamp(),
          unreadBy: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
        const p1Avatar = p1IsViewer ? viewerAvatar : peerAvatar
        const p2Avatar = p1IsViewer ? peerAvatar : viewerAvatar
        if (p1Avatar) payload.p1AvatarUrl = p1Avatar
        if (p2Avatar) payload.p2AvatarUrl = p2Avatar

        await setDoc(chatRef, payload)
        return {
          id: chatId,
          peer: { ...peer, uid: peerUid, fullName: peerName, username: peerHandle, avatarUrl: peerAvatar || peer.avatarUrl },
          participantUids: sortedPair,
          lastMessageText: '',
          lastMessageType: 'text',
          lastSenderUid: '',
          lastMessageAtIso: new Date().toISOString(),
          unreadCount: 0,
          isRemoteSynced: true,
        }
      }
    } catch {
      // Fallback gracefully to local thread when peer has no Firestore user doc or offline
    }
  }

  const localThread: ChatThreadSummary = existingLocal || {
    id: chatId,
    peer: { ...peer, uid: peerUid, fullName: peerName, username: peerHandle },
    participantUids: sortedPair,
    lastMessageText: '',
    lastMessageType: 'text',
    lastSenderUid: '',
    lastMessageAtIso: new Date().toISOString(),
    unreadCount: 0,
    isRemoteSynced: false,
  }
  upsertLocalThread(viewerUid, localThread)
  return localThread
}

export async function sendChatMessage(
  viewer: { uid: string; fullName: string; username: string; avatarUrl?: string },
  peer: ChatPeer,
  input: {
    text: string
    msgType?: 'text' | 'call' | 'share'
    callMode?: 'video' | 'audio'
    callStatus?: 'started' | 'completed' | 'missed' | 'declined'
    callDurationSec?: number
    shareTitle?: string
    shareRoute?: string
  }
): Promise<ChatMessageItem | null> {
  const cleanText = input.text.trim().slice(0, 1500)
  if (!cleanText) return null

  const viewerUid = sanitizeFirestoreDocId(viewer.uid || 'guest', 'guest')
  const peerUid = sanitizeFirestoreDocId(peer.uid, 'traveler')
  if (!isSeedTravelerUid(peerUid) && (await isBlockedBetweenUsers(peerUid))) {
    return null
  }
  const thread = await ensureDirectChatThread(viewer, peer)
  const chatId = thread.id

  const messageId = sanitizeFirestoreDocId(
    `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    `msg_${Date.now()}`
  )
  const senderName = (viewer.fullName || 'Traveler').trim().slice(0, BLUEPRINT_LIMITS.fullNameMax) || 'Traveler'
  const senderUsername = sanitizeUsername(viewer.username || senderName, viewerUid)
  const senderAvatarUrl = safeOptionalHttpUrl(viewer.avatarUrl)
  const msgType = input.msgType || 'text'
  const nowIso = new Date().toISOString()

  const newMessage: ChatMessageItem = {
    id: messageId,
    chatId,
    senderUid: viewerUid,
    senderName,
    senderUsername,
    senderAvatarUrl: senderAvatarUrl || undefined,
    msgType,
    text: cleanText,
    callMode: input.callMode,
    callStatus: input.callStatus,
    callDurationSec: input.callDurationSec,
    shareTitle: input.shareTitle,
    shareRoute: input.shareRoute,
    createdAtIso: nowIso,
  }

  const prevMsgs = readLocalChatMessages(viewerUid, chatId)
  writeLocalChatMessages(viewerUid, chatId, [...prevMsgs, newMessage])

  upsertLocalThread(viewerUid, {
    ...thread,
    lastMessageText: cleanText.slice(0, 500),
    lastMessageType: msgType,
    lastSenderUid: viewerUid,
    lastMessageAtIso: nowIso,
    unreadCount: 0,
  })

  // Emit immediately over authenticated WebSocket for instant peer update
  realtimeChatClient.send({
    type: 'chat:message',
    targetUid: peerUid,
    chatId,
    messageId,
    msgType,
    text: cleanText,
    senderName,
    senderUsername,
    senderAvatarUrl,
  })

  const fbUser = auth.currentUser
  const canPersistFirestore =
    Boolean(fbUser) &&
    fbUser!.uid === viewerUid &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    !isSeedTravelerUid(peerUid) &&
    BLUEPRINT_LIMITS.idPattern.test(chatId) &&
    BLUEPRINT_LIMITS.idPattern.test(messageId)

  if (canPersistFirestore) {
    try {
      const msgPayload: Record<string, unknown> = {
        id: messageId,
        chatId,
        senderUid: viewerUid,
        senderName,
        senderUsername,
        msgType,
        text: cleanText,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }
      if (senderAvatarUrl) msgPayload.senderAvatarUrl = senderAvatarUrl
      if (input.callMode) msgPayload.callMode = input.callMode
      if (input.callStatus) msgPayload.callStatus = input.callStatus
      if (typeof input.callDurationSec === 'number') {
        msgPayload.callDurationSec = Math.max(0, Math.min(86400, Math.round(input.callDurationSec)))
      }
      if (input.shareTitle) msgPayload.shareTitle = input.shareTitle.slice(0, 140)
      if (input.shareRoute) msgPayload.shareRoute = input.shareRoute.slice(0, 160)

      await setDoc(doc(db, 'chats', chatId, 'messages', messageId), msgPayload)

      const sortedPair = thread.participantUids
      const p1IsViewer = sortedPair[0] === viewerUid
      const threadUpdate: Record<string, unknown> = {
        lastMessageText: cleanText.slice(0, 500),
        lastMessageType: msgType,
        lastSenderUid: viewerUid,
        lastMessageAt: serverTimestamp(),
        unreadBy: [peerUid],
        updatedAt: serverTimestamp(),
      }
      if (p1IsViewer) {
        threadUpdate.p1Name = senderName
        threadUpdate.p1Username = senderUsername
        if (senderAvatarUrl) threadUpdate.p1AvatarUrl = senderAvatarUrl
      } else {
        threadUpdate.p2Name = senderName
        threadUpdate.p2Username = senderUsername
        if (senderAvatarUrl) threadUpdate.p2AvatarUrl = senderAvatarUrl
      }

      await updateDoc(doc(db, 'chats', chatId), threadUpdate)
    } catch (err) {
      if (!isOfflineError(err)) {
        // Local persistence still preserves sent message
      }
    }
  }

  return newMessage
}

export async function markChatThreadRead(
  chatId: string,
  viewerUid: string | undefined,
  peerUid?: string
): Promise<void> {
  const effectiveUid = sanitizeFirestoreDocId(viewerUid || 'guest', 'guest')
  const threads = readLocalChatThreads(effectiveUid)
  let changed = false
  const next = threads.map((t) => {
    if (t.id === chatId && t.unreadCount > 0) {
      changed = true
      return { ...t, unreadCount: 0 }
    }
    return t
  })
  if (changed) {
    writeLocalChatThreads(effectiveUid, next)
  }

  if (peerUid && !isSeedTravelerUid(peerUid) && !(await isBlockedBetweenUsers(peerUid))) {
    realtimeChatClient.send({
      type: 'chat:read',
      targetUid: peerUid,
      chatId,
    })
  }

  const fbUser = auth.currentUser
  if (
    viewerUid &&
    fbUser &&
    fbUser.uid === viewerUid &&
    isFirebaseAccountEligibleForFirestore(fbUser) &&
    BLUEPRINT_LIMITS.idPattern.test(chatId)
  ) {
    try {
      const snap = await getDoc(doc(db, 'chats', chatId))
      if (snap.exists()) {
        const data = snap.data()
        const unreadBy = Array.isArray(data.unreadBy) ? data.unreadBy.map(String) : []
        if (unreadBy.includes(viewerUid)) {
          await updateDoc(doc(db, 'chats', chatId), {
            unreadBy: unreadBy.filter((u) => u !== viewerUid),
            updatedAt: serverTimestamp(),
          })
        }
      }
    } catch {}
  }
}

export async function searchDiscoverableChatPeers(
  viewerUid: string | undefined,
  searchQuery = ''
): Promise<ChatPeer[]> {
  const map = new Map<string, ChatPeer>()
  const exclude = viewerUid || ''

  // 1. Friends list
  for (const f of loadLocalFriendsList()) {
    if (!f.uid || f.uid === exclude) continue
    map.set(f.uid, {
      uid: f.uid,
      fullName: f.fullName,
      username: f.username,
      avatarUrl: f.avatarUrl,
      location: f.location,
      relationship: 'friend',
      isSeedAccount: isSeedTravelerUid(f.uid),
    })
  }

  // 2. Following & Followers
  const follow = loadLocalFollowState(viewerUid)
  for (const entry of [...follow.following, ...follow.followers]) {
    if (!entry.uid || entry.uid === exclude) continue
    if (!map.has(entry.uid)) {
      map.set(entry.uid, {
        uid: entry.uid,
        fullName: entry.fullName,
        username: entry.username,
        avatarUrl: entry.avatarUrl,
        location: entry.location,
        relationship: 'following',
        isSeedAccount: isSeedTravelerUid(entry.uid),
      })
    }
  }

  // 3. Starter discoverable travelers
  for (const s of getStarterDiscoverTravelers()) {
    if (!s.uid || s.uid === exclude) continue
    if (!map.has(s.uid)) {
      map.set(s.uid, {
        uid: s.uid,
        fullName: s.fullName,
        username: s.username,
        avatarUrl: s.avatarUrl || DESTINATION_COVERS.defaultMountain,
        location: s.location,
        relationship: 'traveler',
        isSeedAccount: true,
      })
    }
  }

  // 4. Verified Firestore directory & exact search
  const fbUser = auth.currentUser
  if (fbUser && isFirebaseAccountEligibleForFirestore(fbUser)) {
    try {
      const dirAccounts = await searchTravelMateAccounts(searchQuery, viewerUid)
      for (const acc of dirAccounts) {
        if (!acc.uid || acc.uid === exclude) continue
        const existing = map.get(acc.uid)
        map.set(acc.uid, {
          uid: acc.uid,
          fullName: acc.fullName,
          username: acc.username,
          avatarUrl: acc.avatarUrl || existing?.avatarUrl,
          location: acc.location || existing?.location,
          relationship: existing?.relationship || 'traveler',
          isSeedAccount: false,
        })
      }
    } catch {}
  }

  const normalized = searchQuery.trim().replace(/^@+/, '').toLowerCase()
  const all = Array.from(map.values())
  const filtered = normalized
    ? all.filter(
        (p) =>
          p.fullName.toLowerCase().includes(normalized) ||
          p.username.toLowerCase().includes(normalized) ||
          (p.location || '').toLowerCase().includes(normalized)
      )
    : all

  return filtered.sort((a, b) => {
    const score = (p: ChatPeer) =>
      (p.isSeedAccount ? 0 : 100) +
      (p.relationship === 'friend' ? 20 : p.relationship === 'following' ? 10 : 0)
    return score(b) - score(a) || a.fullName.localeCompare(b.fullName)
  })
}
