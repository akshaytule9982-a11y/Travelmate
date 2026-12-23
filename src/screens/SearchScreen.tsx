import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Loader2, Search, UserCheck, UserPlus, X } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { DEFAULT_PROFILE_AVATAR } from '../lib/profileMedia'
import {
  fetchFollowLists,
  followUser,
  isFollowingEntry,
  isSeedTravelerUid,
  loadLocalFollowState,
  unfollowUser,
  type FollowUserEntry,
} from '../lib/followList'
import { loadUserProfile } from '../lib/profile'
import { searchTravelMateAccounts } from '../lib/tripBuddies'

export default function SearchScreen() {
  const nav = useNavigate()
  const [searchParams] = useSearchParams()
  const { user } = useAuth()

  const viewerUid = user?.uid || user?.id
  const inputRef = useRef<HTMLInputElement | null>(null)

  const [query, setQuery] = useState<string>(() => searchParams.get('q') ?? '')
  const [viewerName, setViewerName] = useState('Traveler')
  const [viewerHandle, setViewerHandle] = useState('traveler')
  const [viewerAvatar, setViewerAvatar] = useState<string | undefined>(undefined)

  const [followingList, setFollowingList] = useState<FollowUserEntry[]>(() =>
    loadLocalFollowState(viewerUid).following
  )
  const [directoryAccounts, setDirectoryAccounts] = useState<FollowUserEntry[]>([])
  const [searchingNetwork, setSearchingNetwork] = useState(false)
  const [busyFollowUid, setBusyFollowUid] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2800)
  }

  useEffect(() => {
    setFollowingList(loadLocalFollowState(viewerUid).following)
    let active = true
    if (viewerUid) {
      void fetchFollowLists(viewerUid).then(({ following }) => {
        if (active) setFollowingList(following)
      })
    }
    return () => {
      active = false
    }
  }, [viewerUid])

  useEffect(() => {
    let active = true
    loadUserProfile(
      user
        ? { id: user.id, email: user.email, user_metadata: user.user_metadata }
        : undefined
    ).then(({ profile }) => {
      if (!active) return
      setViewerName(profile.full_name || 'Traveler')
      setViewerHandle((profile.username || 'traveler').replace(/^@+/, ''))
      setViewerAvatar(profile.avatar_url || undefined)
    })
    return () => {
      active = false
    }
  }, [user])

  useEffect(() => {
    const onFollowUpdate = () => {
      setFollowingList(loadLocalFollowState(viewerUid).following)
    }
    window.addEventListener('travelmate_follow_updated', onFollowUpdate)
    return () => window.removeEventListener('travelmate_follow_updated', onFollowUpdate)
  }, [viewerUid])

  // Query ONLY authentic registered TravelMate accounts from Firestore
  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setDirectoryAccounts([])
      setSearchingNetwork(false)
      return
    }

    let active = true
    const runSearch = () => {
      if (!active) return
      setSearchingNetwork(true)
      searchTravelMateAccounts(q, viewerUid)
        .then((accounts) => {
          if (!active) return
          setDirectoryAccounts(
            accounts
              .filter((a) => a.uid && !isSeedTravelerUid(a.uid))
              .map((a) => ({
                uid: a.uid,
                fullName: a.fullName,
                username: a.username,
                avatarUrl: a.avatarUrl,
                coverUrl: a.coverUrl,
                location: a.location,
              }))
          )
        })
        .catch((err) => {
          console.warn('TravelMate directory search failed:', err)
          if (active) setDirectoryAccounts([])
        })
        .finally(() => {
          if (active) setSearchingNetwork(false)
        })
    }

    const timer = window.setTimeout(runSearch, 200)
    const onProfileSync = () => runSearch()
    window.addEventListener('travelmate_profile_updated', onProfileSync)

    return () => {
      active = false
      window.clearTimeout(timer)
      window.removeEventListener('travelmate_profile_updated', onProfileSync)
    }
  }, [query, viewerUid])

  const trimmedQuery = query.trim()
  const normalizedQuery = trimmedQuery.replace(/^@+/, '').toLowerCase()

  const realMatchingAccounts = useMemo<FollowUserEntry[]>(() => {
    if (!normalizedQuery) return []
    const byUid = new Map<string, FollowUserEntry>()
    const addEntry = (entry: FollowUserEntry) => {
      if (!entry.uid || entry.uid === viewerUid) return
      if (isSeedTravelerUid(entry.uid) || entry.isPublicFigure) return
      if (byUid.has(entry.uid)) return
      byUid.set(entry.uid, entry)
    }

    for (const acc of directoryAccounts) addEntry(acc)
    for (const fol of followingList) addEntry(fol)

    const collapsedQuery = normalizedQuery.replace(/[^a-z0-9]/g, '')
    return Array.from(byUid.values()).filter((entry) => {
      const hay = `${entry.uid} ${entry.username} ${entry.fullName} ${entry.location || ''}`.toLowerCase()
      if (hay.includes(normalizedQuery)) return true
      if (collapsedQuery.length >= 2) {
        return hay.replace(/[^a-z0-9]/g, '').includes(collapsedQuery)
      }
      return false
    })
  }, [directoryAccounts, followingList, normalizedQuery, viewerUid])

  const handleBack = () => {
    const historyIdx =
      typeof window !== 'undefined' && typeof window.history.state?.idx === 'number'
        ? window.history.state.idx
        : 0
    if (historyIdx > 0) {
      nav(-1)
      return
    }
    const activeTab = localStorage.getItem('active_tab')
    if (activeTab === 'trips') nav('/trips', { replace: true })
    else if (activeTab === 'profile') nav('/profile', { replace: true })
    else if (activeTab === 'reels') nav('/reels', { replace: true })
    else nav('/home', { replace: true })
  }

  const openProfile = (entry: FollowUserEntry) => {
    nav(`/user/${encodeURIComponent(entry.uid)}`, { state: { author: entry } })
  }

  const handleToggleFollow = async (entry: FollowUserEntry, e: React.MouseEvent) => {
    e.stopPropagation()
    if (busyFollowUid) return
    setBusyFollowUid(entry.uid)
    try {
      const currentlyFollowing = isFollowingEntry(followingList, {
        uid: entry.uid,
        username: entry.username,
      })
      if (currentlyFollowing) {
        setFollowingList(await unfollowUser(entry.uid, viewerUid))
      } else {
        setFollowingList(
          await followUser(entry, {
            uid: viewerUid,
            fullName: viewerName,
            username: viewerHandle.replace(/^@/, ''),
            avatarUrl: viewerAvatar,
          })
        )
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not update follow status.')
    } finally {
      setBusyFollowUid(null)
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-12">
      {/* Clean Search Bar Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-3xl mx-auto px-4 py-2.5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back"
            className="w-11 h-11 -ml-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5 pointer-events-none" />
          </button>

          <div className="flex-1 relative min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search"
              className="w-full h-11 pl-10 pr-10 rounded-xl bg-[#F1F4F9] dark:bg-slate-800 border border-transparent focus:border-[#0072FF] focus:bg-white dark:focus:bg-slate-950 text-sm outline-none transition-colors"
            />
            {searchingNetwork ? (
              <Loader2 className="w-4 h-4 text-[#0072FF] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
            ) : query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  inputRef.current?.focus()
                }}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Authentic Account Search Results Only */}
      {trimmedQuery && (
        <main className="max-w-3xl mx-auto px-0 sm:px-4 pt-3">
          {realMatchingAccounts.length > 0 ? (
            <div className="bg-white dark:bg-slate-900 sm:rounded-2xl border-y sm:border border-slate-200/80 dark:border-slate-800 overflow-hidden divide-y divide-slate-100/80 dark:divide-slate-800/60">
              {realMatchingAccounts.map((entry) => {
                const cleanHandle = entry.username.replace(/^@/, '')
                const following = isFollowingEntry(followingList, {
                  uid: entry.uid,
                  username: entry.username,
                })
                return (
                  <div
                    key={entry.uid}
                    role="button"
                    tabIndex={0}
                    onClick={() => openProfile(entry)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        openProfile(entry)
                      }
                    }}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer text-left"
                  >
                    <img
                      src={entry.avatarUrl || DEFAULT_PROFILE_AVATAR}
                      alt={entry.fullName}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.src = DEFAULT_PROFILE_AVATAR
                      }}
                      className="w-11 h-11 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {cleanHandle}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {entry.fullName}
                        {entry.location ? ` · ${entry.location}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyFollowUid === entry.uid}
                      onClick={(e) => void handleToggleFollow(entry, e)}
                      className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
                        following
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                          : 'bg-[#0095F6] hover:bg-[#007AD9] text-white'
                      }`}
                    >
                      {following ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Following</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Follow</span>
                        </>
                      )}
                    </button>
                  </div>
                )
              })}
            </div>
          ) : !searchingNetwork ? (
            <div className="bg-white dark:bg-slate-900 sm:rounded-2xl border-y sm:border border-slate-200/80 dark:border-slate-800 px-6 py-12 text-center">
              <div className="font-semibold text-sm text-slate-900 dark:text-white">
                No accounts found for “{trimmedQuery}”
              </div>
            </div>
          ) : null}
        </main>
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold shadow-xl">
          {toast}
        </div>
      )}
    </div>
  )
}
