import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  ChevronRight,
  Film,
  Flag,
  MessageCircle,
  Phone,
  Search,
  Send,
  Smile,
  SquarePen,
  Users,
  Video,
  X,
} from 'lucide-react'
import { ReportModal, type ReportTargetDescriptor } from '../components/ReportModal'
import { useVideoCall } from '../contexts/VideoCallContext'
import { useAuth } from '../hooks/useAuth'
import { formatInstagramShortTime } from '../lib/createStore'
import { isSeedTravelerUid, resolveOtherUserProfile } from '../lib/followList'
import {
  ensureDirectChatThread,
  makeDirectChatId,
  markChatThreadRead,
  searchDiscoverableChatPeers,
  sendChatMessage,
  subscribeChatMessages,
  type ChatMessageItem,
  type ChatPeer,
  type ChatThreadSummary,
} from '../lib/messaging'
import { loadUserProfile } from '../lib/profile'
import { realtimeChatClient } from '../lib/realtimeChatClient'

type InboxFilter = 'all' | 'friends' | 'travelers'

const QUICK_EMOJIS = ['👋', '✈️', '🏔️', '📍', '📸', '🔥', '🙌', '🗺️']

const STARTER_PROMPTS = [
  'Hey! 👋',
  'Where are you traveling next? ✈️',
]

function PeerAvatar({
  name,
  avatarUrl,
  isOnline,
  hasRing,
  sizeClass = 'w-12 h-12',
}: {
  name: string
  avatarUrl?: string
  isOnline?: boolean
  hasRing?: boolean
  sizeClass?: string
}) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'TM'

  const avatarNode = avatarUrl ? (
    <img
      src={avatarUrl}
      alt={name}
      referrerPolicy="no-referrer"
      className="w-full h-full rounded-full object-cover bg-slate-100 dark:bg-slate-800"
    />
  ) : (
    <div className="w-full h-full rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white font-bold text-xs flex items-center justify-center">
      {initials}
    </div>
  )

  return (
    <div className={`relative shrink-0 ${sizeClass}`}>
      {hasRing ? (
        <div className="w-full h-full rounded-full p-[2px] bg-gradient-to-tr from-[#0072FF] via-[#00C6FF] to-[#38BDF8]">
          <div className="w-full h-full rounded-full p-[2px] bg-white dark:bg-slate-900">
            {avatarNode}
          </div>
        </div>
      ) : (
        <div className="w-full h-full rounded-full overflow-hidden ring-1 ring-black/5 dark:ring-white/10">
          {avatarNode}
        </div>
      )}
      {isOnline && (
        <span
          title="Active now"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
        />
      )}
    </div>
  )
}

function formatMessageClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

export default function MessagesPage() {
  const nav = useNavigate()
  const loc = useLocation()
  const { chatId: routeChatId } = useParams<{ chatId?: string }>()
  const { user } = useAuth()
  const {
    chatThreads,
    onlineUids,
    startCall,
    queryPeersPresence,
  } = useVideoCall()

  const viewerUid = user?.uid || user?.id
  const routePeerHint = (loc.state as { peer?: ChatPeer } | null)?.peer

  const [viewerProfile, setViewerProfile] = useState<{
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

  const [inboxFilter, setInboxFilter] = useState<InboxFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [discoverPeers, setDiscoverPeers] = useState<ChatPeer[]>([])
  const [activePeer, setActivePeer] = useState<ChatPeer | null>(routePeerHint || null)
  const [activeChatId, setActiveChatId] = useState<string | null>(routeChatId || null)
  const [messages, setMessages] = useState<ChatMessageItem[]>([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [peerTyping, setPeerTyping] = useState(false)
  const [newChatOpen, setNewChatOpen] = useState(false)
  const [modalSearch, setModalSearch] = useState('')
  const [modalResults, setModalResults] = useState<ChatPeer[]>([])
  const [modalLoading, setModalLoading] = useState(false)
  const [reportTarget, setReportTarget] = useState<ReportTargetDescriptor | null>(null)
  const [toastMsg, setToastMsg] = useState<string | null>(null)

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg)
    window.setTimeout(() => setToastMsg((curr) => (curr === msg ? null : curr)), 2400)
  }, [])

  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const lastTypingSentAtRef = useRef<number>(0)
  const typingExpireTimerRef = useRef<number | null>(null)

  useEffect(() => {
    let active = true
    loadUserProfile(
      user ? { id: user.id, email: user.email, user_metadata: user.user_metadata } : undefined
    ).then(({ profile }) => {
      if (!active) return
      setViewerProfile({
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

  useEffect(() => {
    let active = true
    void searchDiscoverableChatPeers(viewerUid, '').then((peers) => {
      if (!active) return
      setDiscoverPeers(peers)
      queryPeersPresence(peers.map((p) => p.uid))
    })
    return () => {
      active = false
    }
  }, [viewerUid, queryPeersPresence])

  useEffect(() => {
    if (!newChatOpen) return
    let active = true
    setModalLoading(true)
    const timer = window.setTimeout(() => {
      void searchDiscoverableChatPeers(viewerUid, modalSearch).then((peers) => {
        if (!active) return
        setModalResults(peers)
        setModalLoading(false)
        queryPeersPresence(peers.map((p) => p.uid))
      })
    }, 160)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [newChatOpen, modalSearch, viewerUid, queryPeersPresence])

  useEffect(() => {
    if (!routeChatId) {
      setActiveChatId(null)
      if (!routePeerHint) setActivePeer(null)
      return
    }
    setActiveChatId(routeChatId)

    if (routePeerHint) {
      setActivePeer(routePeerHint)
      return
    }

    const threadMatch = chatThreads.find((t) => t.id === routeChatId)
    if (threadMatch) {
      setActivePeer(threadMatch.peer)
      return
    }

    const peerMatch = discoverPeers.find(
      (p) => makeDirectChatId(viewerProfile.uid, p.uid) === routeChatId
    )
    if (peerMatch) {
      setActivePeer(peerMatch)
      return
    }

    if (!routeChatId.startsWith('chat_')) {
      void resolveOtherUserProfile(routeChatId).then((resolved) => {
        const computedChatId = makeDirectChatId(viewerProfile.uid, resolved.uid)
        setActivePeer({
          uid: resolved.uid,
          fullName: resolved.fullName,
          username: resolved.username,
          avatarUrl: resolved.avatarUrl,
          location: resolved.location,
          isSeedAccount: isSeedTravelerUid(resolved.uid),
        })
        setActiveChatId(computedChatId)
      })
    }
  }, [routeChatId, routePeerHint, chatThreads, discoverPeers, viewerProfile.uid])

  useEffect(() => {
    if (!activeChatId) {
      setMessages([])
      return
    }
    const unsub = subscribeChatMessages(activeChatId, viewerUid, (list) => {
      setMessages(list)
    })
    void markChatThreadRead(activeChatId, viewerUid, activePeer?.uid)
    return unsub
  }, [activeChatId, viewerUid, activePeer?.uid])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, peerTyping, activeChatId])

  useEffect(() => {
    setPeerTyping(false)
    const unsub = realtimeChatClient.subscribe((ev) => {
      if (
        ev.type === 'chat:typing' &&
        activeChatId &&
        ev.chatId === activeChatId &&
        ev.fromUid === activePeer?.uid
      ) {
        setPeerTyping(ev.isTyping)
        if (typingExpireTimerRef.current !== null) {
          window.clearTimeout(typingExpireTimerRef.current)
        }
        if (ev.isTyping) {
          typingExpireTimerRef.current = window.setTimeout(() => {
            setPeerTyping(false)
          }, 3500)
        }
      }
    })
    return () => {
      unsub()
      if (typingExpireTimerRef.current !== null) {
        window.clearTimeout(typingExpireTimerRef.current)
      }
    }
  }, [activeChatId, activePeer?.uid])

  const openConversationWithPeer = useCallback(
    async (peer: ChatPeer) => {
      setNewChatOpen(false)
      setActivePeer(peer)
      const thread = await ensureDirectChatThread(viewerProfile, peer)
      setActiveChatId(thread.id)
      void markChatThreadRead(thread.id, viewerUid, peer.uid)
      nav(`/messages/${encodeURIComponent(thread.id)}`, { state: { peer } })
    },
    [viewerProfile, viewerUid, nav]
  )

  const handleOpenThread = useCallback(
    (thread: ChatThreadSummary) => {
      setActivePeer(thread.peer)
      setActiveChatId(thread.id)
      void markChatThreadRead(thread.id, viewerUid, thread.peer.uid)
      nav(`/messages/${encodeURIComponent(thread.id)}`, { state: { peer: thread.peer } })
    },
    [viewerUid, nav]
  )

  const handleDraftChange = (val: string) => {
    setDraft(val)
    if (!activeChatId || !activePeer || isSeedTravelerUid(activePeer.uid)) return
    const now = Date.now()
    if (now - lastTypingSentAtRef.current > 1500) {
      lastTypingSentAtRef.current = now
      realtimeChatClient.send({
        type: 'chat:typing',
        targetUid: activePeer.uid,
        chatId: activeChatId,
        isTyping: val.trim().length > 0,
      })
    }
  }

  const handleSendText = async (overrideText?: string) => {
    const textToSend = (overrideText ?? draft).trim()
    if (!textToSend || !activePeer || sending) return
    setSending(true)
    if (!overrideText) setDraft('')
    setEmojiOpen(false)
    if (activeChatId && !isSeedTravelerUid(activePeer.uid)) {
      realtimeChatClient.send({
        type: 'chat:typing',
        targetUid: activePeer.uid,
        chatId: activeChatId,
        isTyping: false,
      })
    }
    try {
      await sendChatMessage(viewerProfile, activePeer, {
        text: textToSend,
        msgType: 'text',
      })
    } finally {
      setSending(false)
    }
  }

  const filteredThreads = useMemo(() => {
    const friendUids = new Set(
      discoverPeers.filter((p) => p.relationship === 'friend').map((p) => p.uid)
    )
    const q = searchQuery.trim().toLowerCase()
    return chatThreads.filter((t) => {
      const isFriend = friendUids.has(t.peer.uid)
      if (inboxFilter === 'friends' && !isFriend) return false
      if (inboxFilter === 'travelers' && isFriend) return false
      if (!q) return true
      return (
        t.peer.fullName.toLowerCase().includes(q) ||
        t.peer.username.toLowerCase().includes(q) ||
        t.lastMessageText.toLowerCase().includes(q)
      )
    })
  }, [chatThreads, discoverPeers, inboxFilter, searchQuery])

  const filteredPeers = useMemo(() => {
    const existingPeerUids = new Set(chatThreads.map((t) => t.peer.uid))
    const q = searchQuery.trim().toLowerCase()
    return discoverPeers.filter((p) => {
      if (inboxFilter === 'friends' && p.relationship !== 'friend') return false
      if (inboxFilter === 'travelers' && p.relationship === 'friend') return false
      if (!q && existingPeerUids.has(p.uid)) return false
      if (!q) return true
      return (
        p.fullName.toLowerCase().includes(q) ||
        p.username.toLowerCase().includes(q)
      )
    })
  }, [discoverPeers, chatThreads, inboxFilter, searchQuery])

  const quickStripPeers = useMemo(() => {
    return discoverPeers.filter((p) => {
      if (inboxFilter === 'friends') return p.relationship === 'friend'
      if (inboxFilter === 'travelers') return p.relationship !== 'friend'
      return true
    })
  }, [discoverPeers, inboxFilter])

  const isPeerOnline = Boolean(activePeer && onlineUids.has(activePeer.uid))
  const isShowingThreadOnMobile = Boolean(activeChatId && activePeer)

  return (
    <div className="min-h-screen bg-[#F5F7FB] dark:bg-slate-950 text-[#1A1D29] dark:text-slate-100 flex flex-col">
      {/* Centered Responsive Split Shell */}
      <div className="max-w-6xl w-full mx-auto flex-1 flex bg-white dark:bg-slate-900 sm:my-5 sm:rounded-3xl sm:border border-slate-200/80 dark:border-slate-800 sm:shadow-[0_12px_40px_-16px_rgba(15,23,42,0.12)] overflow-hidden min-h-screen sm:min-h-[calc(100vh-40px)] sm:max-h-[calc(100vh-40px)]">
        {/* LEFT SIDEBAR: Minimal Chats Section */}
        <aside
          className={`w-full md:w-[360px] lg:w-[390px] shrink-0 border-r border-slate-200/80 dark:border-slate-800 flex flex-col bg-white dark:bg-slate-900 ${
            isShowingThreadOnMobile ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Clean Top Bar */}
          <div className="px-4 h-16 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => nav('/home')}
                aria-label="Back to Home"
                className="w-11 h-11 rounded-2xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="font-['Plus_Jakarta_Sans',sans-serif] text-xl font-extrabold tracking-tight truncate">
                Chats
              </h1>
            </div>

            <button
              type="button"
              onClick={() => setNewChatOpen(true)}
              aria-label="New message"
              className="w-11 h-11 rounded-2xl bg-[#0072FF] hover:bg-[#0060D6] text-white flex items-center justify-center shadow-sm shadow-[#0072FF]/20 transition-all active:scale-95 cursor-pointer shrink-0"
            >
              <SquarePen className="w-4 h-4" />
            </button>
          </div>

          {/* Search & Segmented Filter */}
          <div className="px-4 pt-3.5 pb-3 space-y-3 shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search chats"
                aria-label="Search chats"
                className="w-full h-11 pl-10 pr-9 rounded-2xl bg-slate-100/80 dark:bg-slate-800/90 border border-transparent focus:border-[#0072FF]/50 focus:bg-white dark:focus:bg-slate-800 text-sm outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-400 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100/80 dark:bg-slate-800/80">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'friends', label: 'Friends' },
                  { id: 'travelers', label: 'Travelers' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInboxFilter(tab.id)}
                  className={`h-9 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    inboxFilter === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Horizontal Quick Avatar Strip (1-tap chat open, zero text clutter) */}
          {quickStripPeers.length > 0 && !searchQuery.trim() && (
            <div className="px-4 pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-3.5 overflow-x-auto no-scrollbar py-1">
                {quickStripPeers.slice(0, 12).map((peer) => {
                  const firstName = peer.fullName.split(' ')[0] || peer.fullName
                  const isSelected = activePeer?.uid === peer.uid
                  return (
                    <button
                      key={peer.uid}
                      type="button"
                      onClick={() => void openConversationWithPeer(peer)}
                      className="flex flex-col items-center gap-1.5 w-[58px] shrink-0 group cursor-pointer active:scale-95 transition-transform"
                    >
                      <PeerAvatar
                        name={peer.fullName}
                        avatarUrl={peer.avatarUrl}
                        isOnline={onlineUids.has(peer.uid)}
                        hasRing={!isSelected}
                        sizeClass="w-[52px] h-[52px]"
                      />
                      <span
                        className={`text-[11px] truncate w-full text-center ${
                          isSelected
                            ? 'font-bold text-[#0072FF]'
                            : 'font-medium text-slate-600 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-white'
                        }`}
                      >
                        {firstName}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Clean Conversation Rows */}
          <div className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
            {filteredThreads.map((thread) => {
              const selected = activeChatId === thread.id
              const online = onlineUids.has(thread.peer.uid)
              const isUnread = thread.unreadCount > 0 && !selected

              return (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => handleOpenThread(thread)}
                  className={`w-full px-3 py-3 rounded-2xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#EAF3FF] dark:bg-blue-950/45'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <PeerAvatar
                    name={thread.peer.fullName}
                    avatarUrl={thread.peer.avatarUrl}
                    isOnline={online}
                    sizeClass="w-12 h-12"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[15px] truncate ${
                          isUnread
                            ? 'font-bold text-slate-900 dark:text-white'
                            : 'font-semibold text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {thread.peer.fullName}
                      </span>
                      <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                        {formatInstagramShortTime(thread.lastMessageAtIso)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <span
                        className={`text-[13px] truncate ${
                          isUnread
                            ? 'font-semibold text-slate-800 dark:text-slate-100'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {thread.lastMessageText || 'Say hello'}
                      </span>
                      {isUnread && (
                        <span className="w-2.5 h-2.5 rounded-full bg-[#0072FF] shrink-0" />
                      )}
                    </div>
                  </div>
                </button>
              )
            })}

            {filteredPeers.slice(0, 14).map((peer) => {
              const online = onlineUids.has(peer.uid)
              const selected = activePeer?.uid === peer.uid && !activeChatId

              return (
                <button
                  key={peer.uid}
                  type="button"
                  onClick={() => void openConversationWithPeer(peer)}
                  className={`w-full px-3 py-3 rounded-2xl flex items-center gap-3 text-left transition-colors cursor-pointer group ${
                    selected
                      ? 'bg-[#EAF3FF] dark:bg-blue-950/45'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <PeerAvatar
                    name={peer.fullName}
                    avatarUrl={peer.avatarUrl}
                    isOnline={online}
                    sizeClass="w-12 h-12"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {peer.fullName}
                    </div>
                    <div className="text-[13px] text-slate-500 dark:text-slate-400 truncate">
                      @{peer.username}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-[#0072FF] transition-colors shrink-0" />
                </button>
              )
            })}

            {filteredThreads.length === 0 && filteredPeers.length === 0 && (
              <div className="px-6 py-14 text-center space-y-2">
                <Users className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  No chats found
                </p>
              </div>
            )}
          </div>
        </aside>

        {/* RIGHT PANE: Focused Conversation View */}
        <section
          className={`flex-1 flex flex-col min-w-0 bg-[#F8FAFF] dark:bg-slate-950/60 ${
            isShowingThreadOnMobile ? 'flex' : 'hidden md:flex'
          }`}
        >
          {activePeer && activeChatId ? (
            <>
              {/* Conversation Header */}
              <header className="px-4 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveChatId(null)
                      setActivePeer(null)
                      nav('/messages')
                    }}
                    aria-label="Back to chats"
                    className="md:hidden w-11 h-11 rounded-2xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      nav(`/user/${encodeURIComponent(activePeer.uid)}`, {
                        state: { author: activePeer },
                      })
                    }
                    className="flex items-center gap-3 min-w-0 text-left cursor-pointer group"
                  >
                    <PeerAvatar
                      name={activePeer.fullName}
                      avatarUrl={activePeer.avatarUrl}
                      isOnline={isPeerOnline}
                      sizeClass="w-10 h-10"
                    />
                    <div className="min-w-0">
                      <div className="font-['Plus_Jakarta_Sans',sans-serif] font-bold text-[15px] leading-tight truncate group-hover:text-[#0072FF] transition-colors">
                        {activePeer.fullName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {isPeerOnline ? 'Active now' : `@${activePeer.username}`}
                      </div>
                    </div>
                  </button>
                </div>

                {/* Clean Call Controls */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void startCall(activePeer, 'audio')}
                    aria-label={`Voice call ${activePeer.fullName}`}
                    className="w-11 h-11 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Phone className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void startCall(activePeer, 'video')}
                    aria-label={`Video call ${activePeer.fullName}`}
                    className="w-11 h-11 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Video className="w-5 h-5" />
                  </button>
                </div>
              </header>

              {/* Message Timeline */}
              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-2.5">
                {messages.length === 0 ? (
                  <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center px-4 space-y-4">
                    <PeerAvatar
                      name={activePeer.fullName}
                      avatarUrl={activePeer.avatarUrl}
                      isOnline={isPeerOnline}
                      hasRing
                      sizeClass="w-20 h-20"
                    />
                    <div className="space-y-0.5">
                      <h2 className="font-['Plus_Jakarta_Sans',sans-serif] text-lg font-extrabold tracking-tight">
                        {activePeer.fullName}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        @{activePeer.username}
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                      {STARTER_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void handleSendText(prompt)}
                          className="h-10 px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0072FF] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shadow-2xs"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine =
                      msg.senderUid === viewerProfile.uid || msg.senderUid === viewerUid
                    if (msg.msgType === 'call') {
                      return (
                        <div key={msg.id} className="flex justify-center py-1.5">
                          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 shadow-2xs">
                            <Phone className="w-3.5 h-3.5 text-[#0072FF]" />
                            <span className="font-medium">{msg.text}</span>
                            <span className="text-slate-400 tabular-nums">
                              · {formatMessageClock(msg.createdAtIso)}
                            </span>
                          </div>
                        </div>
                      )
                    }

                    if (msg.msgType === 'share') {
                      const safeRoute =
                        typeof msg.shareRoute === 'string' && msg.shareRoute.startsWith('/')
                          ? msg.shareRoute
                          : null
                      return (
                        <div
                          key={msg.id}
                          className={`group flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          {!isMine && (
                            <PeerAvatar
                              name={activePeer.fullName}
                              avatarUrl={activePeer.avatarUrl}
                              sizeClass="w-7 h-7"
                            />
                          )}
                          <button
                            type="button"
                            disabled={!safeRoute}
                            onClick={() => {
                              if (safeRoute) nav(safeRoute)
                            }}
                            className={`max-w-[78%] sm:max-w-[66%] rounded-2xl p-3 text-left transition-colors ${
                              safeRoute ? 'cursor-pointer hover:opacity-95' : 'cursor-default'
                            } ${
                              isMine
                                ? 'bg-gradient-to-br from-[#0072FF] to-[#0095FF] text-white rounded-br-sm shadow-sm shadow-[#0072FF]/15'
                                : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-sm shadow-2xs'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <div
                                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                  isMine
                                    ? 'bg-white/20 text-white'
                                    : 'bg-blue-50 dark:bg-blue-950/60 text-[#0072FF]'
                                }`}
                              >
                                <Film className="w-5 h-5" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold truncate">
                                  {msg.shareTitle || 'Shared Reel'}
                                </div>
                                <div
                                  className={`text-[11px] truncate ${
                                    isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {msg.text}
                                </div>
                              </div>
                            </div>
                            <div
                              className={`mt-2 flex items-center justify-between text-[10px] font-semibold ${
                                isMine ? 'text-blue-100/90' : 'text-[#0072FF]'
                              }`}
                            >
                              <span>{safeRoute ? 'Tap to watch' : ''}</span>
                              <span className="tabular-nums">
                                {formatMessageClock(msg.createdAtIso)}
                              </span>
                            </div>
                          </button>
                          {!isMine && activeChatId && !isSeedTravelerUid(activePeer.uid) && (
                            <button
                              type="button"
                              aria-label="Report message"
                              title="Report message"
                              onClick={() =>
                                setReportTarget({
                                  targetType: 'message',
                                  targetId: msg.id,
                                  targetUid: msg.senderUid || activePeer.uid,
                                  parentContextId: activeChatId,
                                  displayLabel: `Message from @${activePeer.username}`,
                                })
                              }
                              className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-[#0072FF] hover:bg-slate-100 dark:hover:bg-slate-800 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer shrink-0"
                            >
                              <Flag className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )
                    }

                    return (
                      <div
                        key={msg.id}
                        className={`group flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        {!isMine && (
                          <PeerAvatar
                            name={activePeer.fullName}
                            avatarUrl={activePeer.avatarUrl}
                            sizeClass="w-7 h-7"
                          />
                        )}
                        <div
                          className={`max-w-[76%] sm:max-w-[66%] rounded-2xl px-4 py-2.5 text-[14.5px] leading-relaxed ${
                            isMine
                              ? 'bg-gradient-to-br from-[#0072FF] to-[#0095FF] text-white rounded-br-sm shadow-sm shadow-[#0072FF]/15'
                              : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-sm shadow-2xs'
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                          <div
                            className={`text-[10px] mt-1 text-right tabular-nums ${
                              isMine ? 'text-blue-100/90' : 'text-slate-400'
                            }`}
                          >
                            {formatMessageClock(msg.createdAtIso)}
                          </div>
                        </div>
                        {!isMine && activeChatId && !isSeedTravelerUid(activePeer.uid) && (
                          <button
                            type="button"
                            aria-label="Report message"
                            title="Report message"
                            onClick={() =>
                              setReportTarget({
                                targetType: 'message',
                                targetId: msg.id,
                                targetUid: msg.senderUid || activePeer.uid,
                                parentContextId: activeChatId,
                                displayLabel: `Message from @${activePeer.username}`,
                              })
                            }
                            className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-[#0072FF] hover:bg-slate-100 dark:hover:bg-slate-800 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer shrink-0"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )
                  })
                )}

                {peerTyping && (
                  <div className="flex items-center gap-2">
                    <PeerAvatar
                      name={activePeer.fullName}
                      avatarUrl={activePeer.avatarUrl}
                      sizeClass="w-7 h-7"
                    />
                    <div className="px-4 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-300 font-medium">
                      Typing...
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Clean Floating Composer */}
              <div className="p-3 sm:p-4 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 relative">
                {emojiOpen && (
                  <div className="absolute bottom-full left-4 mb-2 p-2 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl flex items-center gap-1 z-20">
                    {QUICK_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => handleDraftChange(`${draft}${em}`)}
                        className="w-10 h-10 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 text-lg flex items-center justify-center cursor-pointer"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void handleSendText()
                  }}
                  className="flex items-center gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setEmojiOpen((o) => !o)}
                    aria-label="Insert emoji"
                    className="w-11 h-11 rounded-2xl bg-slate-100/80 dark:bg-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors cursor-pointer shrink-0"
                  >
                    <Smile className="w-5 h-5" />
                  </button>

                  <input
                    value={draft}
                    onChange={(e) => handleDraftChange(e.target.value)}
                    placeholder="Message..."
                    aria-label="Message input"
                    className="flex-1 h-11 px-4 rounded-2xl bg-slate-100/80 dark:bg-slate-800 border border-transparent focus:border-[#0072FF]/50 focus:bg-white dark:focus:bg-slate-800 text-sm outline-none transition-colors"
                  />

                  <button
                    type="submit"
                    disabled={!draft.trim() || sending}
                    aria-label="Send message"
                    className="w-11 h-11 rounded-2xl bg-[#0072FF] hover:bg-[#0060D6] disabled:opacity-40 text-white flex items-center justify-center shadow-sm shadow-[#0072FF]/20 transition-all active:scale-95 cursor-pointer shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-5">
              <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-[#EAF3FF] to-[#D6E8FF] dark:from-blue-950/60 dark:to-slate-900 text-[#0072FF] flex items-center justify-center shadow-sm">
                <MessageCircle className="w-9 h-9" />
              </div>
              <div className="space-y-1">
                <h2 className="font-['Plus_Jakarta_Sans',sans-serif] text-xl font-extrabold tracking-tight">
                  Your Messages
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Pick a conversation or start a new chat.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="h-11 px-6 rounded-2xl bg-[#0072FF] hover:bg-[#0060D6] text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm shadow-[#0072FF]/20 transition-all active:scale-95 cursor-pointer"
              >
                <SquarePen className="w-4 h-4" />
                <span>New Message</span>
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Minimal New Message Sheet */}
      {newChatOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="New message"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
            <div className="px-5 h-14 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="font-['Plus_Jakarta_Sans',sans-serif] text-base font-extrabold">
                New Message
              </h3>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                aria-label="Close"
                className="w-10 h-10 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  placeholder="Search by name or @username"
                  autoFocus
                  className="w-full h-11 pl-10 pr-3 rounded-2xl bg-slate-100/80 dark:bg-slate-800 text-sm outline-none focus:ring-2 focus:ring-[#0072FF]/30"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
              {modalLoading ? (
                <div className="py-10 text-center text-xs text-slate-400 font-medium">
                  Searching...
                </div>
              ) : modalResults.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400 font-medium">
                  No travelers found
                </div>
              ) : (
                modalResults.map((peer) => (
                  <button
                    key={peer.uid}
                    type="button"
                    onClick={() => void openConversationWithPeer(peer)}
                    className="w-full px-3 py-2.5 rounded-2xl flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left transition-colors cursor-pointer group"
                  >
                    <PeerAvatar
                      name={peer.fullName}
                      avatarUrl={peer.avatarUrl}
                      isOnline={onlineUids.has(peer.uid)}
                      sizeClass="w-11 h-11"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold truncate">{peer.fullName}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        @{peer.username}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#0072FF] shrink-0" />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <ReportModal
        open={Boolean(reportTarget)}
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onSubmitted={(res) => {
          showToast(res.duplicate ? 'Report already submitted' : 'Report submitted confidentially')
        }}
      />

      {toastMsg && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold shadow-xl">
          {toastMsg}
        </div>
      )}
    </div>
  )
}
