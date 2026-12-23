import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, Search, UserCheck, UserPlus, X } from 'lucide-react'
import { DEFAULT_PROFILE_AVATAR } from '../lib/profileMedia'
import type { TravelStoryGroup } from '../lib/createStore'
import {
  fetchFollowLists,
  followUser,
  isFollowingEntry,
  isSeedTravelerUid,
  loadLocalFollowState,
  unfollowUser,
  type FollowUserEntry,
} from '../lib/followList'
import { searchTravelMateAccounts } from '../lib/tripBuddies'

export interface InstagramSearchBarProps {
  value: string
  onChange: (next: string) => void
  onSelectAuthorFilter?: (author: { name: string; handle: string } | null) => void
  viewerUid?: string
  viewerName: string
  viewerHandle: string
  viewerAvatar?: string
  storyGroups: TravelStoryGroup[]
  feedLocations: string[]
  feedHashtags: string[]
  mobileOpen: boolean
  onMobileOpenChange: (open: boolean) => void
}

export default function InstagramSearchBar({
  value,
  onChange,
  viewerUid,
  viewerName,
  viewerHandle,
  viewerAvatar,
  mobileOpen,
  onMobileOpenChange,
}: InstagramSearchBarProps) {
  const nav = useNavigate()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const desktopInputRef = useRef<HTMLInputElement | null>(null)
  const mobileInputRef = useRef<HTMLInputElement | null>(null)

  const [focused, setFocused] = useState(false)
  const [followingList, setFollowingList] = useState<FollowUserEntry[]>(() =>
    loadLocalFollowState(viewerUid).following
  )
  const [directoryAccounts, setDirectoryAccounts] = useState<FollowUserEntry[]>([])
  const [searchingNetwork, setSearchingNetwork] = useState(false)
  const [busyFollowUid, setBusyFollowUid] = useState<string | null>(null)
  const [followNotice, setFollowNotice] = useState<string | null>(null)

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
    const onFollowUpdate = () => {
      setFollowingList(loadLocalFollowState(viewerUid).following)
    }
    window.addEventListener('travelmate_follow_updated', onFollowUpdate)
    return () => window.removeEventListener('travelmate_follow_updated', onFollowUpdate)
  }, [viewerUid])

  useEffect(() => {
    if (!focused && !mobileOpen) return
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false)
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFocused(false)
        onMobileOpenChange(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [focused, mobileOpen, onMobileOpenChange])

  // Query ONLY authentic registered TravelMate accounts from Firestore
  useEffect(() => {
    const q = value.trim()
    if (!q || (!focused && !mobileOpen)) {
      setDirectoryAccounts([])
      setSearchingNetwork(false)
      return
    }

    let active = true
    const timer = window.setTimeout(() => {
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
        .catch(() => {
          if (active) setDirectoryAccounts([])
        })
        .finally(() => {
          if (active) setSearchingNetwork(false)
        })
    }, 200)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [value, focused, mobileOpen, viewerUid])

  const trimmedQuery = value.trim()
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
    return Array.from(byUid.values())
      .filter((entry) => {
        const hay = `${entry.uid} ${entry.username} ${entry.fullName} ${entry.location || ''}`.toLowerCase()
        if (hay.includes(normalizedQuery)) return true
        if (collapsedQuery.length >= 2) {
          return hay.replace(/[^a-z0-9]/g, '').includes(collapsedQuery)
        }
        return false
      })
      .slice(0, 15)
  }, [directoryAccounts, followingList, normalizedQuery, viewerUid])

  const openProfile = (entry: FollowUserEntry) => {
    setFocused(false)
    onMobileOpenChange(false)
    nav(`/user/${encodeURIComponent(entry.uid)}`, { state: { author: entry } })
  }

  const handleToggleFollow = async (entry: FollowUserEntry, e: React.MouseEvent) => {
    e.stopPropagation()
    if (busyFollowUid) return
    setBusyFollowUid(entry.uid)
    setFollowNotice(null)
    try {
      const following = isFollowingEntry(followingList, {
        uid: entry.uid,
        username: entry.username,
      })
      if (following) {
        setFollowingList(await unfollowUser(entry.uid, viewerUid))
      } else {
        setFollowingList(
          await followUser(entry, {
            uid: viewerUid,
            fullName: viewerName,
            username: viewerHandle.replace(/^@+/, ''),
            avatarUrl: viewerAvatar,
          })
        )
      }
    } catch (err: any) {
      setFollowNotice(err?.message || 'Could not update follow status.')
    } finally {
      setBusyFollowUid(null)
    }
  }

  const showDropdown = (focused || mobileOpen) && Boolean(trimmedQuery)

  return (
    <div
      ref={containerRef}
      className={mobileOpen ? 'flex-1 sm:max-w-md relative' : 'hidden sm:block flex-1 max-w-md relative'}
    >
      {/* Mobile Expanded Header Search */}
      {mobileOpen && (
        <div className="flex items-center gap-2 sm:hidden">
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={mobileInputRef}
              autoFocus
              value={value}
              onFocus={() => setFocused(true)}
              onChange={(e) => {
                onChange(e.target.value)
                setFocused(true)
              }}
              placeholder="Search"
              aria-label="Search"
              className="w-full h-10 pl-9 pr-8 rounded-xl bg-[#EFEFEF] dark:bg-slate-800 border border-transparent focus:border-[#0072FF] focus:bg-white dark:focus:bg-slate-900 text-sm outline-none transition-colors"
            />
            {searchingNetwork ? (
              <Loader2 className="w-4 h-4 text-[#0072FF] animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
            ) : value ? (
              <button
                type="button"
                onClick={() => {
                  onChange('')
                  mobileInputRef.current?.focus()
                }}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => {
              setFocused(false)
              onMobileOpenChange(false)
            }}
            className="min-h-[40px] px-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Desktop / Tablet Search Input */}
      <div className="hidden sm:block relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={desktopInputRef}
          value={value}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            onChange(e.target.value)
            setFocused(true)
          }}
          placeholder="Search"
          aria-label="Search"
          className="w-full h-10 pl-10 pr-10 rounded-xl bg-[#EFEFEF] dark:bg-slate-800 border border-transparent focus:border-[#0072FF] focus:bg-white dark:focus:bg-slate-900 text-sm outline-none transition-colors"
        />
        {searchingNetwork ? (
          <Loader2 className="w-4 h-4 text-[#0072FF] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
        ) : value ? (
          <button
            type="button"
            onClick={() => {
              onChange('')
              desktopInputRef.current?.focus()
            }}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-700 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : null}
      </div>

      {/* Authentic Account Search Results Only */}
      {showDropdown && (
        <div className="fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-[58px] sm:top-[calc(100%+8px)] sm:w-[400px] z-50 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-[0_20px_50px_rgba(15,23,42,0.18)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.65)] overflow-hidden">
          {followNotice && (
            <div className="px-3.5 py-2 bg-amber-50 dark:bg-amber-950/50 text-xs font-medium text-amber-800 dark:text-amber-200">
              {followNotice}
            </div>
          )}
          <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100/80 dark:divide-slate-800/70">
            {realMatchingAccounts.length > 0 ? (
              realMatchingAccounts.map((entry) => {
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
                    className="w-full px-3.5 py-2.5 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer text-left"
                  >
                    <img
                      src={entry.avatarUrl || DEFAULT_PROFILE_AVATAR}
                      alt={entry.fullName}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.src = DEFAULT_PROFILE_AVATAR
                      }}
                      className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {cleanHandle}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {entry.fullName}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyFollowUid === entry.uid}
                      onClick={(e) => void handleToggleFollow(entry, e)}
                      className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold shrink-0 cursor-pointer inline-flex items-center gap-1 transition-colors ${
                        following
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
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
              })
            ) : !searchingNetwork ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No accounts found for “{trimmedQuery}”
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  )
}
