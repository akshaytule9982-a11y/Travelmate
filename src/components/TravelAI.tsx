import { useState, useRef, useEffect } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import { auth } from '../lib/firebase'
import { askTravelAI, streamTravelAI, type GroundingSource } from '../services/travelAI'
import MarkdownMessage from './MarkdownMessage'

type ChatMessage = {
  role: 'user' | 'assistant'
  text: string
  sources?: GroundingSource[]
}

type ChatSession = {
  id: string
  title: string
  updatedAt: number
  msgs: ChatMessage[]
}

const HISTORY_STORAGE_KEY = 'TRAVELAI_HISTORY_V1'

function getHistoryStorageKey(uid?: string): string {
  const active = uid || auth.currentUser?.uid || 'guest'
  return active !== 'guest' ? `${HISTORY_STORAGE_KEY}_${active}` : HISTORY_STORAGE_KEY
}

function dedupeRepeatedItineraryDays(markdown: string): string {
  if (!markdown) return markdown
  const lines = markdown.split('\n')
  const dayHeadingRe = /^(?:#{1,4}\s+|\*\*\s*)Day\s+(\d+)\b(?:\s*[-–—:.]|\s*\*\*|\s*$)/i
  const sectionStopRe = /^(?:#{1,3}\s+|---\s*$|>\s*💡)/

  type Block = { dayNum: number; start: number; end: number; contentLen: number }
  const blocks: Block[] = []

  let idx = 0
  while (idx < lines.length) {
    const trimmed = lines[idx].trim()
    const match = trimmed.match(dayHeadingRe)
    if (match && !trimmed.startsWith('|')) {
      const dayNum = parseInt(match[1], 10)
      const start = idx
      idx++
      while (idx < lines.length) {
        const nextTrimmed = lines[idx].trim()
        if (dayHeadingRe.test(nextTrimmed) && !nextTrimmed.startsWith('|')) break
        if (sectionStopRe.test(nextTrimmed)) break
        idx++
      }
      const end = idx
      const contentLen = lines.slice(start, end).join('').trim().length
      blocks.push({ dayNum, start, end, contentLen })
    } else {
      idx++
    }
  }

  if (blocks.length < 2) return markdown

  const bestByDay = new Map<number, Block>()
  for (const b of blocks) {
    const existing = bestByDay.get(b.dayNum)
    if (!existing || b.contentLen > existing.contentLen) {
      bestByDay.set(b.dayNum, b)
    }
  }

  const removeRanges: Array<[number, number]> = []
  for (const b of blocks) {
    if (bestByDay.get(b.dayNum) !== b) {
      let s = b.start
      if (s > 0 && lines[s - 1].trim() === '---') s -= 1
      removeRanges.push([s, b.end])
    }
  }

  if (removeRanges.length === 0) return markdown

  const filtered = lines.filter((_, lineIdx) =>
    !removeRanges.some(([s, e]) => lineIdx >= s && lineIdx < e)
  )
  return filtered.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

export default function TravelAI() {
  const [open, setOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [isStreaming, setIsStreaming] = useState(false)
  const [msgs, setMsgs] = useState<ChatMessage[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string>('')
  const activeSessionIdRef = useRef<string>('')
  const sendingRef = useRef<boolean>(false)
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [holdingId, setHoldingId] = useState<string | null>(null)
  const [holdReached, setHoldReached] = useState<boolean>(false)
  const [chatToDelete, setChatToDelete] = useState<ChatSession | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null)
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isLongPressRef = useRef<boolean>(false)
  const holdThresholdReachedRef = useRef<boolean>(false)
  const modalOpenedAtRef = useRef<number>(0)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [msgs, loading])

  // Load saved chat history for the active user on mount and auth changes
  useEffect(() => {
    const loadForUid = (uid?: string) => {
      try {
        const raw = localStorage.getItem(getHistoryStorageKey(uid))
        if (raw) {
          const parsed: ChatSession[] = JSON.parse(raw)
          if (Array.isArray(parsed)) {
            setSessions(parsed)
            return
          }
        }
      } catch (e) {
        console.warn('Failed to parse history:', e)
      }
      setSessions([])
    }
    loadForUid(auth.currentUser?.uid)
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      activeSessionIdRef.current = ''
      setActiveSessionId('')
      setMsgs([])
      loadForUid(fbUser?.uid)
    })
    return () => unsub()
  }, [])

  // Listen to open_travelai event from other tabs/nav
  useEffect(() => {
    const handleOpen = () => setOpen(true)
    window.addEventListener('open_travelai', handleOpen)
    return () => window.removeEventListener('open_travelai', handleOpen)
  }, [])

  // Save current conversation into sessions & localStorage
  const saveSessionState = (newMsgs: ChatMessage[]) => {
    if (!newMsgs || newMsgs.length === 0) return

    let currentId = activeSessionIdRef.current
    if (!currentId) {
      currentId = 'chat_' + Date.now()
      activeSessionIdRef.current = currentId
      setActiveSessionId(currentId)
    }

    const firstUserMsg = newMsgs.find(m => m.role === 'user')?.text || ''
    const title = firstUserMsg
      ? (firstUserMsg.length > 36 ? firstUserMsg.slice(0, 36) + '…' : firstUserMsg)
      : 'Travel Chat'

    const updatedSession: ChatSession = {
      id: currentId,
      title,
      updatedAt: Date.now(),
      msgs: newMsgs
    }

    setSessions(prev => {
      const filtered = prev.filter(s => s.id !== currentId)
      const cappedUpdated: ChatSession = {
        ...updatedSession,
        msgs: updatedSession.msgs.slice(-60),
      }
      const nextSessions = [cappedUpdated, ...filtered].slice(0, 30)
      try {
        localStorage.setItem(getHistoryStorageKey(), JSON.stringify(nextSessions))
      } catch (err) {
        console.warn('LocalStorage save failed:', err)
      }
      return nextSessions
    })
  }

  const startNewChat = () => {
    activeSessionIdRef.current = ''
    setMsgs([])
    setActiveSessionId('')
    setSidebarOpen(false)
  }

  const loadSession = (session: ChatSession) => {
    activeSessionIdRef.current = session.id
    setActiveSessionId(session.id)
    setMsgs(session.msgs || [])
    setSidebarOpen(false)
  }

  const deleteSession = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    setSessions(prev => {
      const next = prev.filter(s => s.id !== id)
      try {
        localStorage.setItem(getHistoryStorageKey(), JSON.stringify(next))
      } catch {}
      return next
    })

    if (activeSessionId === id) {
      startNewChat()
    }

    setToastMessage('Chat removed')
    setTimeout(() => setToastMessage(null), 2000)
  }

  const openDeleteDialog = (session: ChatSession) => {
    modalOpenedAtRef.current = Date.now()
    setChatToDelete(session)
  }

  const handleHoldStart = (session: ChatSession) => {
    isLongPressRef.current = false
    holdThresholdReachedRef.current = false
    setHoldingId(session.id)
    setHoldReached(false)
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current)
    }
    // Hold for 2 seconds to give option to delete
    longPressTimerRef.current = setTimeout(() => {
      isLongPressRef.current = true
      holdThresholdReachedRef.current = true
      setHoldReached(true)
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try { navigator.vibrate(35) } catch {}
      }
    }, 1800)
  }

  const handleHoldEnd = (session?: ChatSession) => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }

    const wasThresholdReached = holdThresholdReachedRef.current
    setHoldingId(null)
    setHoldReached(false)

    // Option to delete shown when 2-second hold threshold was met
    if (wasThresholdReached && session) {
      openDeleteDialog(session)
    }

    setTimeout(() => {
      isLongPressRef.current = false
      holdThresholdReachedRef.current = false
    }, 280)
  }

  const clearAllHistory = () => {
    setSessions([])
    try {
      localStorage.removeItem(getHistoryStorageKey())
    } catch {}
    startNewChat()
    setToastMessage('All chats erased')
    setTimeout(() => setToastMessage(null), 2000)
  }

  const send = async (text: string) => {
    if (!text.trim() || sendingRef.current) return
    sendingRef.current = true
    const t = text.trim()
    const historySnapshot = msgs
    const baseWithUser: ChatMessage[] = [
      ...historySnapshot,
      { role: 'user' as const, text: t }
    ]
    setMsgs(baseWithUser)
    setInput('')
    setLoading(true)
    setIsStreaming(true)

    let streamedText = ''
    let collectedSources: GroundingSource[] = []
    let hasStarted = false
    try {
      await streamTravelAI(
        t,
        historySnapshot,
        (chunk) => {
          if (!hasStarted) {
            hasStarted = true
            setLoading(false)
            streamedText = chunk
            setMsgs([...baseWithUser, { role: 'assistant' as const, text: streamedText }])
          } else {
            streamedText += chunk
            setMsgs([...baseWithUser, { role: 'assistant' as const, text: streamedText }])
          }
        },
        (sources) => {
          collectedSources = sources
        }
      )

      if (streamedText.trim()) {
        const cleaned = dedupeRepeatedItineraryDays(streamedText)
        const finalMsgs: ChatMessage[] = [
          ...baseWithUser,
          {
            role: 'assistant' as const,
            text: cleaned,
            ...(collectedSources.length > 0 ? { sources: collectedSources } : {})
          }
        ]
        setMsgs(finalMsgs)
        saveSessionState(finalMsgs)
      } else {
        const rawAns = await askTravelAI(t, historySnapshot)
        const cleaned = dedupeRepeatedItineraryDays(rawAns)
        const finalMsgs: ChatMessage[] = [
          ...baseWithUser,
          { role: 'assistant' as const, text: cleaned }
        ]
        setMsgs(finalMsgs)
        saveSessionState(finalMsgs)
      }
    } catch (streamErr: any) {
      if (streamedText.trim()) {
        const cleaned = dedupeRepeatedItineraryDays(streamedText)
        const finalMsgs: ChatMessage[] = [
          ...baseWithUser,
          {
            role: 'assistant' as const,
            text: cleaned,
            ...(collectedSources.length > 0 ? { sources: collectedSources } : {})
          }
        ]
        setMsgs(finalMsgs)
        saveSessionState(finalMsgs)
      } else {
        try {
          const rawAns = await askTravelAI(t, historySnapshot)
          const cleaned = dedupeRepeatedItineraryDays(rawAns)
          const finalMsgs: ChatMessage[] = [
            ...baseWithUser,
            { role: 'assistant' as const, text: cleaned }
          ]
          setMsgs(finalMsgs)
          saveSessionState(finalMsgs)
        } catch (fallbackErr: any) {
          const errDetail = String(fallbackErr?.message || streamErr?.message || '').trim()
          const friendly = errDetail
            ? `⚠️ ${errDetail}`
            : '⚠️ Unable to reach TravelAI right now. Please try again in a moment.'
          const fallback: ChatMessage[] = [
            ...baseWithUser,
            { role: 'assistant' as const, text: friendly }
          ]
          setMsgs(fallback)
          saveSessionState(fallback)
        }
      }
    } finally {
      sendingRef.current = false
      setLoading(false)
      setIsStreaming(false)
    }
  }

  const copyToClipboard = (text: string, idx: number) => {
    try {
      navigator.clipboard.writeText(text)
      setCopiedIndex(idx)
      setTimeout(() => setCopiedIndex(null), 2000)
    } catch {}
  }

  if (!open) {
    return (
      <button 
        onClick={() => setOpen(true)} 
        className="fixed bottom-[84px] right-4 w-12 h-12 rounded-full bg-[#0A84FF] text-white flex items-center justify-center shadow-lg z-[99] text-xl cursor-pointer hover:brightness-105 active:scale-95 transition-all"
        title="Open TravelAI"
      >
        ✦
      </button>
    )
  }

  return (
    <div className="fixed inset-0 z-[100] bg-[#0D0D0D] text-white flex flex-col font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[1100] px-4 py-2 rounded-full bg-white dark:bg-white text-black dark:text-black text-xs font-semibold shadow-2xl animate-in fade-in slide-in-from-top-2 duration-150">
          {toastMessage}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {chatToDelete && (
        <div 
          className="fixed inset-0 z-[1200] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={(e) => {
            if (Date.now() - modalOpenedAtRef.current < 250) return
            if (e.target === e.currentTarget) setChatToDelete(null)
          }}
        >
          <div 
            className="bg-[#1C1C1E] border border-white/10 rounded-2xl max-w-sm w-full p-5 shadow-2xl text-center space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-full bg-red-500/15 text-red-400 mx-auto flex items-center justify-center text-xl">
              🗑
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-white">Delete Chat</h3>
              <p className="text-sm text-white/80 font-medium">Are you sure you want to delete the chat?</p>
              <p className="text-xs text-white/40 truncate max-w-[260px] mx-auto pt-1 font-mono">
                "{chatToDelete.title}"
              </p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setChatToDelete(null)}
                className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={(e) => {
                  if (Date.now() - modalOpenedAtRef.current < 250) return
                  deleteSession(chatToDelete.id, e)
                  setChatToDelete(null)
                }}
                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition-colors cursor-pointer shadow-lg shadow-red-600/30"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* History Sidebar */}
      <div 
        className={`fixed inset-y-0 left-0 z-50 w-72 bg-[#171717] border-r border-white/10 flex flex-col transition-transform duration-300 ease-in-out ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-3.5 border-b border-white/10 flex items-center justify-between">
          <button 
            onClick={startNewChat}
            className="flex-1 mr-2 flex items-center gap-2 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium transition-colors cursor-pointer"
          >
            <span className="text-sm font-bold">+</span>
            <span>New chat</span>
          </button>
          <button 
            onClick={() => setSidebarOpen(false)}
            className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-sm text-white/60 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-4">
          {sessions.length === 0 ? (
            <div className="p-4 text-center text-white/40 text-xs">
              No previous chats yet
            </div>
          ) : (
            <div>
              <div className="px-2 py-1 text-[11px] font-semibold text-white/40 uppercase tracking-wider">
                <span>Recent Chats</span>
              </div>
              <div className="space-y-1 mt-1">
                {sessions.map(s => {
                  const isActive = activeSessionId === s.id
                  const isHolding = holdingId === s.id
                  return (
                    <div
                      key={s.id}
                      onPointerDown={() => handleHoldStart(s)}
                      onPointerUp={() => handleHoldEnd(s)}
                      onPointerLeave={() => handleHoldEnd()}
                      onPointerCancel={() => handleHoldEnd()}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        openDeleteDialog(s)
                      }}
                      onClick={() => {
                        if (!isLongPressRef.current && !holdThresholdReachedRef.current) {
                          loadSession(s)
                        }
                      }}
                      className={`group relative flex items-center justify-between p-2.5 rounded-xl cursor-pointer select-none transition-all overflow-hidden ${
                        isHolding
                          ? holdReached 
                            ? 'scale-[0.98] bg-red-500/25 border border-red-500/60 text-white shadow-inner'
                            : 'scale-[0.99] bg-white/10 border border-white/20 text-white shadow-inner'
                          : isActive 
                            ? 'bg-white/15 text-white font-medium' 
                            : 'text-white/70 hover:bg-white/5 hover:text-white'
                      }`}
                      title="Open chat"
                    >
                      {/* Hold progress fill */}
                      {isHolding && (
                        <div className="absolute inset-0 rounded-xl overflow-hidden pointer-events-none z-0">
                          <div className={`h-full animate-hold-fill ${holdReached ? 'bg-red-500/40' : 'bg-red-500/25'}`} />
                        </div>
                      )}

                      <div className="relative z-10 flex items-center gap-2.5 min-w-0 pr-8">
                        <span className="text-xs shrink-0 text-white/40 group-hover:text-white/70">
                          {isHolding ? (holdReached ? '🗑' : '⏳') : '💬'}
                        </span>
                        <div className="truncate text-xs">
                          {isHolding 
                            ? (holdReached ? 'Release to confirm' : 'Holding…') 
                            : s.title}
                        </div>
                      </div>

                      {/* Options button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          openDeleteDialog(s)
                        }}
                        className="opacity-70 md:opacity-0 md:group-hover:opacity-100 hover:opacity-100 hover:text-red-400 p-1.5 text-xs text-white/50 transition-all absolute right-1.5 z-10 rounded-lg hover:bg-white/10"
                        title="Options to delete chat"
                      >
                        🗑
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-white/10 shrink-0 bg-[#111111]">
          {sessions.length > 0 ? (
            <button
              onClick={clearAllHistory}
              className="w-full py-2.5 px-3 rounded-xl bg-white/5 hover:bg-red-500/20 text-white/60 hover:text-red-400 text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2 border border-white/5 hover:border-red-500/30"
              title="Erase all conversation history"
            >
              <span>🗑</span>
              <span>Clear all chats</span>
            </button>
          ) : (
            <div className="text-center text-[11px] text-white/30 py-1">
              Chat history is empty
            </div>
          )}
        </div>
      </div>

      {/* Sidebar Backdrop */}
      {sidebarOpen && (
        <div 
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs transition-opacity"
        />
      )}

      {/* Header - CLEAN - No pencil, no icons, no tagline */}
      <div className="h-[56px] px-4 flex items-center justify-between border-b border-white/10 shrink-0">
        <div className="flex items-center gap-3">
          <button 
            onClick={() => setSidebarOpen(true)} 
            className="text-white/60 hover:text-white cursor-pointer text-lg p-1 transition-colors"
            title="Chat history"
          >
            ☰
          </button>
          <h1 className="font-bold text-[18px] tracking-wide">TravelAI</h1>
        </div>
        <button 
          onClick={() => setOpen(false)} 
          className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center hover:bg-white/20 transition-colors cursor-pointer"
        >
          ✕
        </button>
      </div>

      <div className="flex-1 overflow-auto p-4 space-y-6 max-w-[760px] mx-auto w-full">
        {msgs.length === 0 && (
          <div className="pt-12 sm:pt-16 pb-6 space-y-6 animate-in fade-in duration-200">
            <div>
              <h2 className="text-[28px] sm:text-[34px] font-bold text-white tracking-tight leading-tight">
                Where would you like<br />
                <span className="bg-gradient-to-r from-[#60A5FA] to-[#A78BFA] bg-clip-text text-transparent">
                  to travel next?
                </span>
              </h2>
              <p className="text-white/40 text-[14px] mt-2 max-w-md">
                Plan day-by-day itineraries, estimate budgets in INR ₹, find hidden cafes, or get packing advice.
              </p>
            </div>

            {/* ChatGPT / Gemini style starter prompt chips */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              {[
                { icon: '🏖️', title: '4-Day Budget Goa Trip', desc: 'Hidden beaches, cafes & scooter routes under ₹15k' },
                { icon: '🏔️', title: 'Himachal Offbeat Trek', desc: 'Scenic mountain trails, homestays & local food' },
                { icon: '🍣', title: 'Tokyo & Kyoto 7-Day Plan', desc: 'Bullet trains, shrines, ramen & realistic costs' },
                { icon: '💰', title: 'Cost Calculator for Kerala', desc: 'Houseboats, spice hills & beach stays for 2' },
              ].map((card, idx) => (
                <button
                  key={idx}
                  onClick={() => send(card.title + ' — ' + card.desc)}
                  className="text-left p-3.5 rounded-2xl bg-[#161616] hover:bg-[#202020] border border-white/5 hover:border-white/15 transition-all group cursor-pointer"
                >
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-base">{card.icon}</span>
                    <span className="text-[13.5px] font-semibold text-white/90 group-hover:text-white">{card.title}</span>
                  </div>
                  <p className="text-[12px] text-white/40 line-clamp-1 group-hover:text-white/60">{card.desc}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {msgs.map((m: any, i: number) => (
          <div key={i} className="animate-in fade-in duration-150">
            {m.role === 'user' ? (
              <div className="flex justify-end">
                <div className="bg-[#2B5CFF] text-white px-5 py-3 rounded-[22px] rounded-br-[6px] max-w-[85%] text-[15px] leading-relaxed shadow-sm">
                  {m.text}
                </div>
              </div>
            ) : (
              <div className="flex gap-3 items-start group">
                <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#0A84FF] to-[#5E5CE6] flex items-center justify-center text-white text-xs font-bold shrink-0 mt-1 shadow-md shadow-blue-500/10">
                  ✦
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] font-semibold text-white/50 mb-1 flex items-center gap-2">
                    <span>TravelAI</span>
                  </div>
                  <div className="bg-[#1A1A1A] border border-white/5 px-5 py-4 rounded-[22px] rounded-tl-[6px] text-[15px] leading-relaxed shadow-sm">
                    <MarkdownMessage content={m.text} />
                    {Array.isArray(m.sources) && m.sources.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-white/10 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-white/40 mr-1">Sources:</span>
                        {m.sources.map((src: GroundingSource, sIdx: number) => (
                          <a
                            key={sIdx}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-[#60A5FA] transition-colors max-w-[190px] truncate"
                          >
                            <span className="truncate">{src.title}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                  {/* ChatGPT style message action bar */}
                  <div className="flex items-center gap-2 mt-1.5 px-1">
                    <button
                      onClick={() => copyToClipboard(m.text, i)}
                      className="text-xs text-white/40 hover:text-white flex items-center gap-1.5 py-1 px-2 rounded-md hover:bg-white/5 transition-colors cursor-pointer"
                      title="Copy response"
                    >
                      {copiedIndex === i ? (
                        <>
                          <span className="text-green-400">✓</span>
                          <span className="text-green-400 font-medium">Copied</span>
                        </>
                      ) : (
                        <>
                          <span>📋</span>
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="flex gap-3 items-start animate-in fade-in duration-150">
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#0A84FF] to-[#5E5CE6] flex items-center justify-center text-white text-xs font-bold shrink-0 mt-1 animate-pulse">
              ✦
            </div>
            <div className="bg-[#1A1A1A] border border-white/5 px-5 py-3.5 rounded-[22px] rounded-tl-[6px] flex items-center gap-2 text-white/60 text-sm">
              <span className="w-2 h-2 rounded-full bg-[#0A84FF] animate-bounce" style={{ animationDelay: '0ms' }} />
              <span className="w-2 h-2 rounded-full bg-[#0A84FF] animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-2 h-2 rounded-full bg-[#0A84FF] animate-bounce" style={{ animationDelay: '300ms' }} />
              <span className="ml-1 text-xs text-white/40">TravelAI is thinking...</span>
            </div>
          </div>
        )}
        <div ref={bottomRef}/>
      </div>

      <div className="p-3 border-t border-white/10 bg-[#0D0D0D]">
        <div className="max-w-[760px] mx-auto flex gap-2">
          <div className="flex-1 bg-[#1E1E1E] rounded-full px-5 py-3 flex items-center">
            <input 
              value={input} 
              onChange={e => setInput(e.target.value)} 
              onKeyDown={e => e.key === 'Enter' && send(input)} 
              placeholder="Ask anything" 
              className="w-full bg-transparent dark:bg-transparent border-0 outline-none focus:outline-none focus:ring-0 text-[15px] text-white dark:text-white placeholder:text-white/40" 
            />
          </div>
          <button 
            onClick={() => send(input)} 
            disabled={!input.trim() || loading || isStreaming}
            className="w-11 h-11 rounded-full bg-[#2A2A2A] hover:bg-[#3A3A3A] transition-colors flex items-center justify-center cursor-pointer disabled:opacity-40"
          >
            ↑
          </button>
        </div>
      </div>
    </div>
  )
}
