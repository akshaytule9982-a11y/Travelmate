import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Compass, Search, UserCheck, UserPlus, Users, X } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import {
  fetchFollowLists,
  fetchOtherUserFollowLists,
  followUser,
  getOtherUserConnections,
  getStarterDiscoverTravelers,
  isFollowingEntry,
  isSeedTravelerUid,
  loadLocalFollowState,
  removeFollower,
  resolveOtherUserProfile,
  subscribeToOtherUserFollowLists,
  unfollowUser,
  type FollowUserEntry,
} from '../lib/followList'
import { loadUserProfile } from '../lib/profile'
import { searchTravelMateAccounts } from '../lib/tripBuddies'

type ConnectionTab = 'followers' | 'following' | 'discover'

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'TM'
  return parts
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

function normalizeTab(raw: string | undefined, allowDiscover: boolean): ConnectionTab {
  if (raw === 'following') return 'following'
  if (raw === 'discover' && allowDiscover) return 'discover'
  return 'followers'
}

export default function FollowListPage() {
  const nav = useNavigate()
  const loc = useLocation()
  const { userId, tab: routeTab } = useParams<{ userId?: string; tab?: string }>()
  const { user } = useAuth()

  const isOtherUser = Boolean(userId)
  const viewerUid = user?.uid || user?.id
  const activeTab = normalizeTab(routeTab, !isOtherUser)

  const locationAuthorHint = (loc.state as { author?: Partial<FollowUserEntry> } | null)?.author

  const [viewerProfile, setViewerProfile] = useState<{
    uid: string
    fullName: string
    username: string
    avatarUrl?: string
    location?: string
  }>({
    uid: viewerUid || 'guest',
    fullName: user?.user_metadata?.full_name || user?.displayName || 'Traveler',
    username: user?.email ? user.email.split('@')[0] : 'traveler',
    avatarUrl: user?.user_metadata?.avatar_url || user?.photoURL || undefined,
    location: '',
  })

  const [targetUser, setTargetUser] = useState<FollowUserEntry | null>(
    isOtherUser && userId
      ? {
          uid: decodeURIComponent(userId),
          fullName: locationAuthorHint?.fullName || 'Traveler',
          username: locationAuthorHint?.username || decodeURIComponent(userId),
          avatarUrl: locationAuthorHint?.avatarUrl,
          location: locationAuthorHint?.location,
        }
      : null
  )

  const [myFollowers, setMyFollowers] = useState<FollowUserEntry[]>(
    () => loadLocalFollowState(viewerUid).followers
  )
  const [myFollowing, setMyFollowing] = useState<FollowUserEntry[]>(
    () => loadLocalFollowState(viewerUid).following
  )

  const [searchQuery, setSearchQuery] = useState('')
  const [directoryResults, setDirectoryResults] = useState<FollowUserEntry[]>([])
  const [searchingDirectory, setSearchingDirectory] = useState(false)
  const [busyUid, setBusyUid] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [remoteConnections, setRemoteConnections] = useState<{
    followers: FollowUserEntry[]
    following: FollowUserEntry[]
  } | null>(null)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2400)
  }

  useEffect(() => {
    let active = true
    loadUserProfile(
      user
        ? { id: user.id, email: user.email, user_metadata: user.user_metadata }
        : undefined
    ).then(({ profile }) => {
      if (!active) return
      setViewerProfile({
        uid: viewerUid || profile.id || 'guest',
        fullName: profile.full_name || 'Traveler',
        username: profile.username || 'traveler',
        avatarUrl: profile.avatar_url || undefined,
        location: profile.location || '',
      })
    })
    return () => {
      active = false
    }
  }, [user, viewerUid])

  useEffect(() => {
    let active = true
    void fetchFollowLists(viewerUid).then(({ followers, following }) => {
      if (!active) return
      setMyFollowers(followers)
      setMyFollowing(following)
    })

    const onFollowUpdate = () => {
      const latest = loadLocalFollowState(viewerUid)
      setMyFollowers(latest.followers)
      setMyFollowing(latest.following)
    }
    window.addEventListener('travelmate_follow_updated', onFollowUpdate)
    return () => {
      active = false
      window.removeEventListener('travelmate_follow_updated', onFollowUpdate)
    }
  }, [viewerUid])

  useEffect(() => {
    if (!userId) {
      setTargetUser(null)
      return
    }
    let active = true
    void resolveOtherUserProfile(userId, locationAuthorHint).then((resolved) => {
      if (!active) return
      setTargetUser(resolved)
    })
    return () => {
      active = false
    }
  }, [userId, locationAuthorHint])

  useEffect(() => {
    setRemoteConnections(null)
    if (
      !isOtherUser ||
      !targetUser?.uid ||
      isSeedTravelerUid(targetUser.uid) ||
      targetUser.isPublicFigure
    ) {
      return
    }
    let active = true
    void fetchOtherUserFollowLists(targetUser.uid).then((conns) => {
      if (active && conns) setRemoteConnections(conns)
    })
    const unsubscribe = subscribeToOtherUserFollowLists(targetUser.uid, viewerUid, (conns) => {
      if (active) setRemoteConnections(conns)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [isOtherUser, targetUser?.uid, targetUser?.isPublicFigure, viewerUid])

  useEffect(() => {
    if (isOtherUser || activeTab !== 'discover') return
    let active = true
    const runFetch = () => {
      if (!active) return
      setSearchingDirectory(true)
      void searchTravelMateAccounts(searchQuery, viewerUid)
        .then((accounts) => {
          if (!active) return
          setDirectoryResults(
            accounts.map((a) => ({
              uid: a.uid,
              fullName: a.fullName,
              username: a.username,
              avatarUrl: a.avatarUrl,
              location: a.location,
            }))
          )
        })
        .finally(() => {
          if (active) setSearchingDirectory(false)
        })
    }

    const timer = window.setTimeout(runFetch, searchQuery.trim() ? 180 : 0)
    const onRefresh = () => runFetch()
    window.addEventListener('travelmate_profile_updated', onRefresh)

    return () => {
      active = false
      window.clearTimeout(timer)
      window.removeEventListener('travelmate_profile_updated', onRefresh)
    }
  }, [isOtherUser, activeTab, searchQuery, viewerUid])

  const displayedConnections = useMemo(() => {
    if (!isOtherUser || !targetUser) {
      return { followers: myFollowers, following: myFollowing }
    }
    const viewerIsFollowing = isFollowingEntry(myFollowing, {
      uid: targetUser.uid,
      username: targetUser.username,
    })
    return getOtherUserConnections(
      targetUser,
      {
        uid: viewerProfile.uid,
        fullName: viewerProfile.fullName,
        username: viewerProfile.username,
        avatarUrl: viewerProfile.avatarUrl,
        location: viewerProfile.location,
      },
      viewerIsFollowing,
      remoteConnections
    )
  }, [isOtherUser, targetUser, myFollowers, myFollowing, viewerProfile, remoteConnections])

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const matches = (entry: FollowUserEntry) => {
      if (!q) return true
      return (
        entry.fullName.toLowerCase().includes(q) ||
        entry.username.toLowerCase().includes(q) ||
        (entry.location || '').toLowerCase().includes(q)
      )
    }

    if (activeTab === 'followers') return displayedConnections.followers.filter(matches)
    if (activeTab === 'following') return displayedConnections.following.filter(matches)

    const map = new Map<string, FollowUserEntry>()
    for (const acc of directoryResults) {
      if (acc.uid !== viewerUid) map.set(acc.uid, acc)
    }
    for (const seed of getStarterDiscoverTravelers()) {
      if (seed.uid !== viewerUid && !map.has(seed.uid)) {
        map.set(seed.uid, seed)
      }
    }
    return Array.from(map.values()).filter(matches)
  }, [activeTab, searchQuery, displayedConnections, directoryResults, viewerUid])

  const switchTab = (nextTab: ConnectionTab) => {
    if (isOtherUser && userId) {
      nav(`/user/${encodeURIComponent(userId)}/connections/${nextTab}`, {
        replace: true,
        state: loc.state,
      })
    } else {
      nav(`/profile/connections/${nextTab}`, { replace: true })
    }
  }

  const handleBack = () => {
    if (window.history.length > 1) {
      nav(-1)
      return
    }
    if (isOtherUser && userId) {
      nav(`/user/${encodeURIComponent(userId)}`, { state: loc.state })
    } else {
      nav('/profile')
    }
  }

  const openTravelerProfile = (entry: FollowUserEntry) => {
    const cleanEntryHandle = entry.username.replace(/^@/, '').toLowerCase()
    const cleanViewerHandle = viewerProfile.username.replace(/^@/, '').toLowerCase()
    const isSelf =
      (viewerUid && entry.uid === viewerUid) ||
      entry.uid === viewerProfile.uid ||
      (cleanEntryHandle && cleanEntryHandle === cleanViewerHandle)

    if (isSelf) {
      nav('/profile')
      return
    }

    nav(`/user/${encodeURIComponent(entry.uid)}`, {
      state: { author: entry },
    })
  }

  const runAction = async (uid: string, fn: () => Promise<void> | void) => {
    setBusyUid(uid)
    try {
      await fn()
    } catch (err: any) {
      showToast(err?.message || 'Could not update follow status.')
    } finally {
      setBusyUid((curr) => (curr === uid ? null : curr))
    }
  }

  const handleFollow = async (entry: FollowUserEntry) => {
    const next = await followUser(entry, viewerProfile)
    setMyFollowing(next)
    showToast(`Following ${entry.fullName}`)
  }

  const handleUnfollow = async (entry: FollowUserEntry) => {
    const next = await unfollowUser(entry.uid, viewerProfile.uid)
    setMyFollowing(next)
    showToast(`Unfollowed ${entry.fullName}`)
  }

  const handleRemoveFollower = async (entry: FollowUserEntry) => {
    const next = await removeFollower(entry.uid, viewerProfile.uid)
    setMyFollowers(next)
    showToast(`Removed ${entry.fullName} from followers`)
  }

  const headerHandle = isOtherUser
    ? (targetUser?.username || decodeURIComponent(userId || 'traveler')).replace(/^@/, '')
    : viewerProfile.username.replace(/^@/, '')

  const headerTitle = isOtherUser ? targetUser?.fullName || `@${headerHandle}` : `@${headerHandle}`

  return (
    <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 text-slate-900 dark:text-white flex flex-col">
      {/* Sticky Full-Screen Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-2xl mx-auto px-4 h-[56px] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back"
            className="w-10 h-10 -ml-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="flex-1 min-w-0 text-center">
            <h1 className="text-sm sm:text-base font-bold truncate">{headerTitle}</h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              @{headerHandle} · {isOtherUser ? 'Connections' : 'Your Network'}
            </p>
          </div>

          <div className="w-10 h-10 shrink-0 flex items-center justify-end">
            {!isOtherUser && activeTab !== 'discover' && (
              <button
                type="button"
                onClick={() => switchTab('discover')}
                aria-label="Find travelers"
                title="Discover Travelers"
                className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-[#0072FF] cursor-pointer"
              >
                <Compass className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* Full-Width Segmented Tab Switcher */}
        <div className="max-w-2xl mx-auto px-4 pb-3">
          <div
            className={`grid gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800 ${
              isOtherUser ? 'grid-cols-2' : 'grid-cols-3'
            }`}
          >
            <button
              type="button"
              onClick={() => switchTab('followers')}
              className={`min-h-[40px] px-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer tabular-nums ${
                activeTab === 'followers'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Followers ({displayedConnections.followers.length})
            </button>
            <button
              type="button"
              onClick={() => switchTab('following')}
              className={`min-h-[40px] px-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer tabular-nums ${
                activeTab === 'following'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Following ({displayedConnections.following.length})
            </button>
            {!isOtherUser && (
              <button
                type="button"
                onClick={() => switchTab('discover')}
                className={`min-h-[40px] px-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  activeTab === 'discover'
                    ? 'bg-white dark:bg-slate-800 text-[#0072FF] shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Discover
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 py-4 space-y-3">
        {/* Search Bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeTab === 'discover'
                ? 'Search travelers by name, @username, or city...'
                : `Search ${activeTab}...`
            }
            className="w-full h-11 pl-10 pr-10 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm outline-none focus:border-[#0072FF] shadow-2xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-400 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Traveler Rows */}
        {activeTab === 'discover' && searchingDirectory && filteredList.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-400">
            Searching TravelMate travelers...
          </div>
        ) : filteredList.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 py-14 px-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 mx-auto flex items-center justify-center text-slate-400">
              <Users className="w-5 h-5" />
            </div>
            <div className="text-sm font-bold">
              {searchQuery.trim()
                ? 'No matching travelers'
                : activeTab === 'followers'
                  ? 'No followers yet'
                  : activeTab === 'following'
                    ? 'Not following anyone yet'
                    : 'No travelers found'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
              {activeTab === 'followers'
                ? 'Share trips and travel stories to connect with fellow explorers.'
                : activeTab === 'following'
                  ? 'Follow travelers to keep up with their routes, reels, and guides.'
                  : 'Try searching a different name, @handle, or city.'}
            </p>
            {!isOtherUser && activeTab !== 'discover' && !searchQuery.trim() && (
              <button
                type="button"
                onClick={() => switchTab('discover')}
                className="min-h-[40px] px-5 rounded-xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
              >
                Discover Travelers
              </button>
            )}
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden shadow-2xs">
            {filteredList.map((entry) => {
              const cleanHandle = entry.username.replace(/^@/, '')
              const cleanViewerHandle = viewerProfile.username.replace(/^@/, '').toLowerCase()
              const isSelfRow =
                (viewerUid && entry.uid === viewerUid) ||
                entry.uid === viewerProfile.uid ||
                cleanHandle.toLowerCase() === cleanViewerHandle
              const isFollowing = isFollowingEntry(myFollowing, {
                uid: entry.uid,
                username: entry.username,
              })
              const followsYou = isFollowingEntry(myFollowers, {
                uid: entry.uid,
                username: entry.username,
              })
              const isBusy = busyUid === entry.uid

              return (
                <div
                  key={`${activeTab}-${entry.uid}`}
                  className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => openTravelerProfile(entry)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
                  >
                    {entry.avatarUrl ? (
                      <img
                        src={entry.avatarUrl}
                        alt={entry.fullName}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] flex items-center justify-center text-white text-xs font-bold shrink-0">
                        {getInitials(entry.fullName)}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-slate-900 dark:text-white truncate group-hover:text-[#0072FF] transition-colors">
                        {entry.fullName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1.5">
                        <span className="truncate">@{cleanHandle}</span>
                        {entry.location && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{entry.location}</span>
                          </>
                        )}
                        {followsYou && (isOtherUser || activeTab !== 'followers') && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#0072FF] font-medium shrink-0">
                              Follows you
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>

                  {!isSelfRow && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isOtherUser && activeTab === 'followers' ? (
                        <>
                          {isFollowing ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void runAction(entry.uid, () => handleUnfollow(entry))}
                              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
                            >
                              Following
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void runAction(entry.uid, () => handleFollow(entry))}
                              className="min-h-[38px] px-3 rounded-xl bg-[#0072FF] hover:bg-blue-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Follow back
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void runAction(entry.uid, () => handleRemoveFollower(entry))
                            }
                            className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 hover:border-rose-200 dark:hover:border-rose-900 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Remove
                          </button>
                        </>
                      ) : isFollowing ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void runAction(entry.uid, () => handleUnfollow(entry))}
                          className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 hover:text-rose-600 hover:border-rose-200 dark:hover:border-rose-900 cursor-pointer disabled:opacity-50"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Following</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void runAction(entry.uid, () => handleFollow(entry))}
                          className="min-h-[38px] px-3.5 rounded-xl bg-[#0072FF] hover:bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>{followsYou ? 'Follow back' : 'Follow'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </main>

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold shadow-xl">
          {toast}
        </div>
      )}
    </div>
  )
}
