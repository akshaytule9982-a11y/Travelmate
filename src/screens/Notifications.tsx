import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import {
  ArrowLeft,
  Bell,
  Check,
  CheckCheck,
  Compass,
  Heart,
  Loader2,
  MapPin,
  MessageCircle,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { formatInstagramShortTime } from '../lib/createStore'
import { DESTINATION_COVERS } from '../lib/destinationCovers'
import { DEFAULT_PROFILE_AVATAR } from '../lib/profileMedia'
import {
  fetchFollowLists,
  followUser,
  isFollowingEntry,
  loadLocalFollowState,
  unfollowUser,
  type FollowUserEntry,
} from '../lib/followList'
import {
  buildActivityNotifications,
  loadReadNotificationIds,
  markNotificationsRead,
  type ActivityNotificationItem,
} from '../lib/notificationsFeed'
import { loadUserProfile } from '../lib/profile'
import {
  respondToTripBuddyInvite,
  subscribeToTripNotifications,
  type TripBuddyInvite,
} from '../lib/tripBuddies'
import { isFirebaseAccountEligibleForFirestore } from '../lib/userSync'

export default function Notifications() {
  const nav = useNavigate()
  const loc = useLocation()
  const { user, firebaseUser } = useAuth()

  const [incomingInvites, setIncomingInvites] = useState<TripBuddyInvite[]>([])
  const [sentAccepted, setSentAccepted] = useState<TripBuddyInvite[]>([])
  const [respondingId, setRespondingId] = useState<string | null>(null)
  const [busyFollowUid, setBusyFollowUid] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [viewerName, setViewerName] = useState('Traveler')
  const [viewerHandle, setViewerHandle] = useState('traveler')
  const [viewerAvatar, setViewerAvatar] = useState<string | undefined>(undefined)
  const [readIds, setReadIds] = useState<Set<string>>(() =>
    loadReadNotificationIds(user?.uid || user?.id)
  )
  const [followersList, setFollowersList] = useState<FollowUserEntry[]>(() =>
    loadLocalFollowState(user?.uid || user?.id).followers
  )
  const [followingList, setFollowingList] = useState<FollowUserEntry[]>(() =>
    loadLocalFollowState(user?.uid || user?.id).following
  )

  const viewerUid = user?.uid || user?.id
  const isVerifiedUser = isFirebaseAccountEligibleForFirestore(firebaseUser) && Boolean(user?.uid)

  useEffect(() => {
    setReadIds(loadReadNotificationIds(viewerUid))
    const initial = loadLocalFollowState(viewerUid)
    setFollowersList(initial.followers)
    setFollowingList(initial.following)
    let active = true
    if (viewerUid) {
      void fetchFollowLists(viewerUid).then(({ followers, following }) => {
        if (!active) return
        setFollowersList(followers)
        setFollowingList(following)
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
    const syncRead = () => setReadIds(loadReadNotificationIds(viewerUid))
    const syncFollow = () => {
      const latest = loadLocalFollowState(viewerUid)
      setFollowersList(latest.followers)
      setFollowingList(latest.following)
    }
    window.addEventListener('travelmate_notifications_updated', syncRead)
    window.addEventListener('travelmate_follow_updated', syncFollow)
    return () => {
      window.removeEventListener('travelmate_notifications_updated', syncRead)
      window.removeEventListener('travelmate_follow_updated', syncFollow)
    }
  }, [viewerUid])

  useEffect(() => {
    if (!isVerifiedUser || !user?.uid) {
      setIncomingInvites([])
      setSentAccepted([])
      return
    }
    return subscribeToTripNotifications(user.uid, (incoming, accepted) => {
      setIncomingInvites(incoming)
      setSentAccepted(accepted)
    })
  }, [isVerifiedUser, user?.uid])

  const allItems = useMemo(
    () =>
      buildActivityNotifications({
        viewerUid,
        viewerHandle,
        incomingInvites,
        sentAccepted,
        readIds,
        followers: followersList,
      }),
    [viewerUid, viewerHandle, incomingInvites, sentAccepted, readIds, followersList]
  )

  const unreadCount = useMemo(
    () => allItems.filter((item) => !item.isRead).length,
    [allItems]
  )

  const showNotice = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr))
    }, 3000)
  }, [])

  const handleMarkAllRead = () => {
    const next = markNotificationsRead(
      viewerUid,
      allItems.map((i) => i.id)
    )
    setReadIds(next)
    showNotice('All notifications marked as read')
  }

  const handleRespond = async (
    invite: TripBuddyInvite,
    decision: 'accepted' | 'declined',
    notifId: string
  ) => {
    if (respondingId) return
    setRespondingId(invite.id)
    try {
      await respondToTripBuddyInvite(invite, decision)
      setReadIds(markNotificationsRead(viewerUid, [notifId]))
      if (decision === 'accepted') {
        const destLabel =
          invite.tripStatus === 'Completed' ? 'Journeys Completed' : 'Ongoing Journey'
        showNotice(`Accepted! "${invite.tripTitle}" was added to your ${destLabel}.`)
      } else {
        showNotice(`Declined invite for "${invite.tripTitle}".`)
      }
    } catch (err: any) {
      showNotice(err?.message || 'Could not update invite right now.')
    } finally {
      setRespondingId(null)
    }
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
            username: viewerHandle,
            avatarUrl: viewerAvatar,
          })
        )
      }
    } catch (err: any) {
      showNotice(err?.message || 'Could not update follow status.')
    } finally {
      setBusyFollowUid(null)
    }
  }

  const openActivityItem = (item: ActivityNotificationItem) => {
    setReadIds(markNotificationsRead(viewerUid, [item.id]))
    if (item.routeTarget) {
      nav(item.routeTarget, item.followUser ? { state: { author: item.followUser } } : undefined)
    } else if (item.actorUid && !item.actorUid.startsWith('demo')) {
      nav(`/user/${encodeURIComponent(item.actorUid)}`)
    }
  }

  const renderActivityIconBadge = (kind: ActivityNotificationItem['kind']) => {
    if (kind === 'trip_invite') {
      return (
        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#0072FF] text-white border-2 border-white dark:border-slate-950 flex items-center justify-center">
          <Compass className="w-2.5 h-2.5" />
        </span>
      )
    }
    if (kind === 'trip_accepted') {
      return (
        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-500 text-white border-2 border-white dark:border-slate-950 flex items-center justify-center">
          <Users className="w-2.5 h-2.5" />
        </span>
      )
    }
    if (kind === 'trip_declined') {
      return (
        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-slate-500 text-white border-2 border-white dark:border-slate-950 flex items-center justify-center">
          <X className="w-2.5 h-2.5" />
        </span>
      )
    }
    if (kind === 'follow') {
      return (
        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-indigo-500 text-white border-2 border-white dark:border-slate-950 flex items-center justify-center">
          <UserPlus className="w-2.5 h-2.5" />
        </span>
      )
    }
    if (kind === 'like') {
      return (
        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-rose-500 text-white border-2 border-white dark:border-slate-950 flex items-center justify-center">
          <Heart className="w-2.5 h-2.5 fill-current" />
        </span>
      )
    }
    return (
      <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-sky-500 text-white border-2 border-white dark:border-slate-950 flex items-center justify-center">
        <MessageCircle className="w-2.5 h-2.5" />
      </span>
    )
  }

  const handleBack = () => {
    const fromRoute = (loc.state as { from?: string } | null)?.from
    if (fromRoute && fromRoute.startsWith('/') && fromRoute !== '/notifications') {
      nav(fromRoute, { replace: true })
      return
    }
    const historyIdx =
      typeof window !== 'undefined' && typeof window.history.state?.idx === 'number'
        ? window.history.state.idx
        : 0
    if (historyIdx > 0) {
      nav(-1)
      return
    }
    const activeTab = localStorage.getItem('active_tab')
    if (activeTab === 'home') nav('/home', { replace: true })
    else if (activeTab === 'profile') nav('/profile', { replace: true })
    else if (activeTab === 'reels') nav('/reels', { replace: true })
    else nav('/trips', { replace: true })
  }

  return (
    <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-12">
      {toast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-2.5 rounded-full text-xs font-semibold shadow-xl">
          {toast}
        </div>
      )}

      {/* Full-Screen Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              aria-label="Go back"
              className="relative z-10 w-11 h-11 -ml-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 flex items-center justify-center cursor-pointer transition-all shrink-0"
            >
              <ArrowLeft className="w-5 h-5 pointer-events-none" />
            </button>
            <h1 className="font-bold text-lg leading-tight tracking-tight truncate">
              Notifications
            </h1>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              aria-label="Mark all read"
              title="Mark all read"
              className="w-10 h-10 rounded-full text-[#0072FF] hover:bg-blue-50 dark:hover:bg-blue-950/50 inline-flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            >
              <CheckCheck className="w-5 h-5" />
            </button>
          )}
        </div>
      </header>

      {/* Notifications List */}
      <main className="max-w-3xl mx-auto px-0 sm:px-4 pt-3 sm:pt-5">
        <div className="bg-white dark:bg-slate-900 sm:rounded-2xl border-y sm:border border-slate-200/80 dark:border-slate-800 overflow-hidden">
          {allItems.length === 0 ? (
            <div className="px-6 py-16 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
                <Bell className="w-5 h-5" />
              </div>
              <div className="font-semibold text-sm text-slate-900 dark:text-white">
                No notifications
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100/80 dark:divide-slate-800/60">
              {allItems.map((item) => {
                    const isInvite = item.kind === 'trip_invite' && item.invite
                    const isPendingInvite = isInvite && item.invite?.status === 'pending'
                    const isBusyInvite = isInvite && respondingId === item.invite?.id
                    const isCompletedTrip = item.invite?.tripStatus === 'Completed'
                    const isFollowing = item.followUser
                      ? isFollowingEntry(followingList, {
                          uid: item.followUser.uid,
                          username: item.followUser.username,
                        })
                      : false

                    return (
                      <div
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => openActivityItem(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            openActivityItem(item)
                          }
                        }}
                        className={`px-4 py-3.5 transition-colors cursor-pointer ${
                          !item.isRead
                            ? 'bg-blue-50/40 dark:bg-blue-950/15 hover:bg-blue-50/70 dark:hover:bg-blue-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-900/60'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div className="flex items-center gap-2 shrink-0">
                            {!item.isRead && (
                              <span
                                aria-hidden="true"
                                className="w-1.5 h-1.5 rounded-full bg-[#0095F6] shrink-0"
                              />
                            )}
                            <div className="relative w-11 h-11">
                              <img
                                src={item.actorAvatar || DEFAULT_PROFILE_AVATAR}
                                alt={item.actorName}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  e.currentTarget.src = DEFAULT_PROFILE_AVATAR
                                }}
                                className="w-11 h-11 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                              />
                              {renderActivityIconBadge(item.kind)}
                            </div>
                          </div>

                          <div className="flex-1 min-w-0">
                            <p className="text-sm leading-snug text-slate-800 dark:text-slate-100">
                              <span className="font-semibold text-slate-950 dark:text-white">
                                {item.actorName}
                              </span>{' '}
                              <span className="text-slate-600 dark:text-slate-300">
                                {item.message}
                              </span>{' '}
                              <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
                                {formatInstagramShortTime(new Date(item.timestampMs).toISOString())}
                              </span>
                            </p>

                            {item.previewText && !isInvite && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {item.previewText}
                              </p>
                            )}

                            {/* Compact Inline Trip Preview for Trip Invites */}
                            {isInvite && item.invite && (
                              <div
                                className="mt-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-2.5 flex items-center gap-3"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <img
                                  src={item.invite.coverUrl || DESTINATION_COVERS.defaultMountain}
                                  alt={item.invite.tripDestination}
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    e.currentTarget.src = DESTINATION_COVERS.defaultMountain
                                  }}
                                  className="w-12 h-12 rounded-lg object-cover shrink-0"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                                    {item.invite.flag ? `${item.invite.flag} ` : ''}
                                    {item.invite.tripTitle}
                                  </div>
                                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate mt-0.5">
                                    <MapPin className="w-3 h-3 text-[#0072FF] shrink-0" />
                                    <span className="truncate">
                                      {item.invite.routeSummary || item.invite.tripDestination}
                                    </span>
                                    <span aria-hidden="true"> · </span>
                                    <span className="tabular-nums shrink-0">
                                      {item.invite.durationDays || 1} Days
                                    </span>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Action Buttons for Pending Invites */}
                            {isPendingInvite && item.invite && (
                              <div
                                className="flex items-center gap-2 mt-2.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  disabled={Boolean(isBusyInvite)}
                                  onClick={() =>
                                    void handleRespond(item.invite!, 'accepted', item.id)
                                  }
                                  className="flex-1 min-h-[40px] px-4 rounded-xl bg-[#0072FF] hover:bg-[#005FD6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
                                >
                                  {isBusyInvite ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" />
                                  )}
                                  <span>Join Trip</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(isBusyInvite)}
                                  onClick={() =>
                                    void handleRespond(item.invite!, 'declined', item.id)
                                  }
                                  className="min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60 transition-colors"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  <span>Decline</span>
                                </button>
                              </div>
                            )}

                            {isInvite && item.invite?.status === 'accepted' && (
                              <div
                                className="flex items-center justify-between gap-2 mt-2"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                                  <Check className="w-3.5 h-3.5" />
                                  <span>
                                    Added to{' '}
                                    {isCompletedTrip ? 'Journeys Completed' : 'Ongoing Journey'}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    nav(
                                      `/trip/${encodeURIComponent(
                                        item.invite!.acceptedTripId || item.invite!.tripId
                                      )}`
                                    )
                                  }
                                  className="px-3 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-[#0072FF] text-xs font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  View Trip
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Right Side: Follow back / Buddies / Thumbnail */}
                          {item.kind === 'follow' && item.followUser ? (
                            <button
                              type="button"
                              disabled={busyFollowUid === item.followUser.uid}
                              onClick={(e) => void handleToggleFollow(item.followUser!, e)}
                              className={`min-h-[34px] px-3.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
                                isFollowing
                                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                                  : 'bg-[#0095F6] hover:bg-[#007AD9] text-white'
                              }`}
                            >
                              {isFollowing ? (
                                <>
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Following</span>
                                </>
                              ) : (
                                <span>Follow back</span>
                              )}
                            </button>
                          ) : (item.kind === 'trip_accepted' || item.kind === 'trip_declined') && item.invite ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                nav(`/trip/${encodeURIComponent(item.invite!.tripId)}/buddies`)
                              }}
                              className="min-h-[34px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
                            >
                              Buddies
                            </button>
                          ) : !isInvite && item.thumbnailUrl ? (
                            <img
                              src={item.thumbnailUrl}
                              alt="Preview"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                e.currentTarget.src = DESTINATION_COVERS.defaultMountain
                              }}
                              className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
