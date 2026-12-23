import { useEffect, useMemo, useState } from 'react'
import { Check, Compass, Link2, Loader2, Search, Share2, X } from 'lucide-react'
import type { CreatedReel } from '../lib/createStore'
import { fetchFollowLists, loadLocalFollowState } from '../lib/followList'
import { sendChatMessage } from '../lib/messaging'
import { copyTextWithFallback } from '../lib/reelsSync'
import { fetchFriendsList, loadLocalFriendsList } from '../lib/sharedFeed'
import { searchTravelMateAccounts } from '../lib/tripBuddies'

interface ShareRecipient {
  uid: string
  fullName: string
  username: string
  avatarUrl?: string
  location?: string
}

interface ShareReelModalProps {
  open: boolean
  reel: CreatedReel | null
  viewer: {
    uid: string
    fullName: string
    username: string
    avatarUrl?: string
  }
  onClose: () => void
  onShared?: (recipientUsername?: string) => void
  onNotify?: (msg: string) => void
  onPlanTrip?: (location: string) => void
}

function isRealTravelMateUid(uid: string, viewerUid?: string): boolean {
  if (!uid || uid === 'guest') return false
  if (viewerUid && uid === viewerUid) return false
  if (uid.startsWith('seed_') || uid.startsWith('pf_')) return false
  return true
}

export function ShareReelModal({
  open,
  reel,
  viewer,
  onClose,
  onShared,
  onNotify,
  onPlanTrip,
}: ShareReelModalProps) {
  const [searchText, setSearchText] = useState('')
  const [baseRecipients, setBaseRecipients] = useState<ShareRecipient[]>([])
  const [searchResults, setSearchResults] = useState<ShareRecipient[]>([])
  const [loadingBase, setLoadingBase] = useState(false)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [sendingIds, setSendingIds] = useState<Record<string, boolean>>({})
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({})

  useEffect(() => {
    if (!open) {
      setSearchText('')
      setSearchResults([])
      setSearchError(null)
      setSentIds({})
      setSendingIds({})
      return
    }

    let active = true
    const mergeUnique = (items: ShareRecipient[]): ShareRecipient[] => {
      const map = new Map<string, ShareRecipient>()
      for (const item of items) {
        if (!isRealTravelMateUid(item.uid, viewer.uid)) continue
        const key = item.uid
        if (!map.has(key)) {
          map.set(key, {
            uid: item.uid,
            fullName: item.fullName || 'Traveler',
            username: (item.username || 'traveler').replace(/^@+/, ''),
            avatarUrl: item.avatarUrl,
            location: item.location,
          })
        }
      }
      return Array.from(map.values())
    }

    // Immediate local cache
    const localFriends = loadLocalFriendsList(viewer.uid)
    const localFollow = loadLocalFollowState(viewer.uid)
    setBaseRecipients(
      mergeUnique([
        ...localFriends,
        ...localFollow.following,
        ...localFollow.followers,
      ])
    )

    setLoadingBase(true)
    Promise.all([
      fetchFriendsList(viewer.uid).catch(() => []),
      fetchFollowLists(viewer.uid).catch(() => ({ followers: [], following: [] })),
    ])
      .then(([friends, follow]) => {
        if (!active) return
        setBaseRecipients(
          mergeUnique([
            ...friends,
            ...follow.following,
            ...follow.followers,
          ])
        )
      })
      .finally(() => {
        if (active) setLoadingBase(false)
      })

    return () => {
      active = false
    }
  }, [open, viewer.uid, reel?.id])

  useEffect(() => {
    if (!open) return
    const q = searchText.trim()
    if (!q) {
      setSearchResults([])
      setSearchError(null)
      setSearching(false)
      return
    }

    let active = true
    setSearching(true)
    setSearchError(null)
    const timer = window.setTimeout(() => {
      searchTravelMateAccounts(q)
        .then((accounts) => {
          if (!active) return
          const cleaned: ShareRecipient[] = accounts
            .filter((acc) => isRealTravelMateUid(acc.uid, viewer.uid))
            .map((acc) => ({
              uid: acc.uid,
              fullName: acc.fullName || 'Traveler',
              username: (acc.username || 'traveler').replace(/^@+/, ''),
              avatarUrl: acc.avatarUrl,
              location: acc.location,
            }))
          setSearchResults(cleaned)
        })
        .catch(() => {
          if (!active) return
          setSearchError('Could not search TravelMate users. Try again.')
        })
        .finally(() => {
          if (active) setSearching(false)
        })
    }, 260)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [open, searchText, viewer.uid])

  const displayedRecipients = useMemo(() => {
    const q = searchText.trim().toLowerCase()
    if (!q) return baseRecipients
    const localMatches = baseRecipients.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.username.toLowerCase().includes(q)
    )
    const map = new Map<string, ShareRecipient>()
    for (const item of [...localMatches, ...searchResults]) {
      if (!map.has(item.uid)) map.set(item.uid, item)
    }
    return Array.from(map.values())
  }, [baseRecipients, searchResults, searchText])

  if (!open || !reel) return null

  const shareUrl = `${window.location.origin}/reels/${encodeURIComponent(reel.id)}`
  const shareRoute = `/reels/${encodeURIComponent(reel.id)}`
  const reelLabel = reel.caption || reel.title || reel.location || 'Reel'

  const handleSendToUser = async (person: ShareRecipient) => {
    if (sendingIds[person.uid] || sentIds[person.uid]) return
    setSendingIds((prev) => ({ ...prev, [person.uid]: true }))
    try {
      const msg = await sendChatMessage(
        {
          uid: viewer.uid,
          fullName: viewer.fullName,
          username: viewer.username,
          avatarUrl: viewer.avatarUrl,
        },
        {
          uid: person.uid,
          fullName: person.fullName,
          username: person.username,
          avatarUrl: person.avatarUrl,
          location: person.location,
        },
        {
          text: `Shared a reel: ${reelLabel.slice(0, 100)}${
            reel.location && reel.location !== reelLabel ? ` · ${reel.location}` : ''
          }`,
          msgType: 'share',
          shareTitle: reelLabel.slice(0, 140),
          shareRoute: shareRoute.slice(0, 160),
        }
      )
      if (msg) {
        setSentIds((prev) => ({ ...prev, [person.uid]: true }))
        onShared?.(person.username)
        onNotify?.(`Sent to @${person.username}`)
      } else {
        onNotify?.('Could not send reel')
      }
    } catch {
      onNotify?.('Could not send reel')
    } finally {
      setSendingIds((prev) => ({ ...prev, [person.uid]: false }))
    }
  }

  const handleCopyLink = async () => {
    const ok = await copyTextWithFallback(shareUrl)
    if (ok) {
      onShared?.()
      onNotify?.('Link copied')
    } else {
      onNotify?.('Could not copy link')
    }
  }

  const handleNativeShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: reelLabel.slice(0, 80),
          text: reel.location && reel.location !== reelLabel
            ? `${reelLabel} — ${reel.location}`
            : reelLabel,
          url: shareUrl,
        })
        onShared?.()
        onNotify?.('Reel shared')
      } else {
        await handleCopyLink()
      }
    } catch {
      // User cancelled native share sheet
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1060] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl border border-[#E6EAF2] dark:border-slate-800 p-4 space-y-3.5 shadow-2xl max-h-[82vh] flex flex-col"
      >
        <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto sm:hidden" />

        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold">Send Reel</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share sheet"
            className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search TravelMate users..."
            className="w-full min-h-[40px] pl-10 pr-4 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs outline-none focus:border-[#0072FF]"
          />
          {searching && (
            <Loader2 className="w-4 h-4 text-[#0072FF] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
          )}
        </div>

        {searchError && (
          <div className="text-xs text-rose-600 dark:text-rose-400 px-1">{searchError}</div>
        )}

        <div className="overflow-y-auto py-1 flex-1 min-h-[120px]">
          {loadingBase && displayedRecipients.length === 0 ? (
            <div className="h-28 flex items-center justify-center text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : displayedRecipients.length === 0 ? (
            <div className="h-28 flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400 px-4">
              {searchText.trim()
                ? 'No TravelMate users found.'
                : 'Search by name or @username to send this reel.'}
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {displayedRecipients.map((person) => {
                const isSent = Boolean(sentIds[person.uid])
                const isSending = Boolean(sendingIds[person.uid])
                return (
                  <button
                    key={person.uid}
                    type="button"
                    disabled={isSending}
                    onClick={() => void handleSendToUser(person)}
                    className="flex flex-col items-center gap-1.5 text-center cursor-pointer group disabled:opacity-60"
                  >
                    <div className="relative">
                      {person.avatarUrl ? (
                        <img
                          src={person.avatarUrl}
                          alt={person.fullName}
                          referrerPolicy="no-referrer"
                          className="w-14 h-14 rounded-full object-cover border border-black/10 dark:border-white/10"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white text-sm font-bold flex items-center justify-center">
                          {person.fullName.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      {isSending ? (
                        <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#0072FF] text-white flex items-center justify-center border-2 border-white dark:border-slate-900">
                          <Loader2 className="w-3 h-3 animate-spin" />
                        </div>
                      ) : isSent ? (
                        <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#0072FF] text-white flex items-center justify-center border-2 border-white dark:border-slate-900">
                          <Check className="w-3 h-3" />
                        </div>
                      ) : null}
                    </div>
                    <span className="text-[11px] font-medium truncate w-full">
                      {isSent ? 'Sent' : person.fullName}
                    </span>
                    <span className="text-[10px] text-slate-400 truncate w-full -mt-1">
                      @{person.username}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className={`pt-2 border-t border-[#E6EAF2] dark:border-slate-800 grid gap-2 ${reel.location ? 'grid-cols-3' : 'grid-cols-2'}`}>
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="min-h-[42px] px-2 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Copy link</span>
          </button>
          <button
            type="button"
            onClick={() => void handleNativeShare()}
            className="min-h-[42px] px-2 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Share</span>
          </button>
          {reel.location && (
            <button
              type="button"
              onClick={() => {
                onClose()
                onPlanTrip?.(reel.location)
              }}
              className="min-h-[42px] px-2 rounded-xl bg-[#0072FF] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Plan Trip</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
