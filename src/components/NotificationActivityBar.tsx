import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BellOff,
  Check,
  CheckCheck,
  Compass,
  Heart,
  Loader2,
  Maximize2,
  MessageCircle,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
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
  type ActivityNotificationItem,
} from '../lib/notificationsFeed'
import {
  respondToTripBuddyInvite,
  type TripBuddyInvite,
} from '../lib/tripBuddies'

export interface NotificationActivityBarProps {
  open: boolean
  onClose: () => void
  viewerUid?: string
  viewerName: string
  viewerHandle: string
  viewerAvatar?: string
  incomingInvites: TripBuddyInvite[]
  sentAccepted: TripBuddyInvite[]
  readIds: Set<string>
  onMarkRead: (ids: string[]) => void
  onNotifyToast?: (msg: string) => void
  anchorRef?: React.RefObject<HTMLDivElement | null>
}

export default function NotificationActivityBar({
  open,
  onClose,
  viewerUid,
  viewerName,
  viewerHandle,
  viewerAvatar,
  incomingInvites,
  sentAccepted,
  readIds,
  onMarkRead,
  onNotifyToast,
  anchorRef,
}: NotificationActivityBarProps) {
  const nav = useNavigate()
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [respondingId, setRespondingId] = useState<string | null>(null)
  const [busyFollowUid, setBusyFollowUid] = useState<string | null>(null)
  const [followersList, setFollowersList] = useState<FollowUserEntry[]>(() =>
    loadLocalFollowState(viewerUid).followers
  )
  const [followingList, setFollowingList] = useState<FollowUserEntry[]>(() =>
    loadLocalFollowState(viewerUid).following
  )

  useEffect(() => {
    const latest = loadLocalFollowState(viewerUid)
    setFollowersList(latest.followers)
    setFollowingList(latest.following)
    let active = true
    if (open && viewerUid) {
      void fetchFollowLists(viewerUid).then(({ followers, following }) => {
        if (!active) return
        setFollowersList(followers)
        setFollowingList(following)
      })
    }
    return () => {
      active = false
    }
  }, [viewerUid, open])

  useEffect(() => {
    const sync = () => {
      const latest = loadLocalFollowState(viewerUid)
      setFollowersList(latest.followers)
      setFollowingList(latest.following)
    }
    window.addEventListener('travelmate_follow_updated', sync)
    return () => window.removeEventListener('travelmate_follow_updated', sync)
  }, [viewerUid])

  useEffect(() => {
    if (!open) return
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node
      if (anchorRef?.current?.contains(target)) return
      if (panelRef.current && !panelRef.current.contains(target)) {
        onClose()
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [open, onClose, anchorRef])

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

  const visibleItems = useMemo(() => allItems.slice(0, 24), [allItems])

  if (!open) return null

  const handleRespondInvite = async (
    invite: TripBuddyInvite,
    decision: 'accepted' | 'declined',
    notifId: string
  ) => {
    if (respondingId) return
    setRespondingId(invite.id)
    try {
      const { addedTrip } = await respondToTripBuddyInvite(invite, decision)
      onMarkRead([notifId])
      onNotifyToast?.(
        decision === 'accepted'
          ? `Joined "${invite.tripTitle}"! Opening trip...`
          : `Declined invite for "${invite.tripTitle}"`
      )
      if (decision === 'accepted') {
        onClose()
        const targetId = addedTrip?.id || invite.acceptedTripId || invite.tripId
        nav(`/trip/${encodeURIComponent(String(targetId))}`, addedTrip ? { state: { trip: addedTrip } } : undefined)
      }
    } catch (err: any) {
      onNotifyToast?.(err?.message || 'Could not update invite right now.')
    } finally {
      setRespondingId(null)
    }
  }

  const handleToggleFollowBack = async (entry: FollowUserEntry, e: React.MouseEvent) => {
    e.stopPropagation()
    if (busyFollowUid) return
    setBusyFollowUid(entry.uid)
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
      onNotifyToast?.(err?.message || 'Could not update follow status.')
    } finally {
      setBusyFollowUid(null)
    }
  }

  const handleRowOpen = (item: ActivityNotificationItem) => {
    onMarkRead([item.id])
    if (item.routeTarget) {
      onClose()
      nav(item.routeTarget, item.followUser ? { state: { author: item.followUser } } : undefined)
    } else if (item.actorUid && !item.actorUid.startsWith('demo')) {
      onClose()
      nav(`/user/${encodeURIComponent(item.actorUid)}`)
    }
  }

  const renderBadgeIcon = (kind: ActivityNotificationItem['kind']) => {
    if (kind === 'trip_invite') {
      return (
        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#0072FF] text-white border-2 border-white dark:border-slate-900 flex items-center justify-center">
          <Compass className="w-2.5 h-2.5" />
        </span>
      )
    }
    if (kind === 'trip_accepted') {
      return (
        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-500 text-white border-2 border-white dark:border-slate-900 flex items-center justify-center">
          <Users className="w-2.5 h-2.5" />
        </span>
      )
    }
    if (kind === 'trip_declined') {
      return (
        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-slate-500 text-white border-2 border-white dark:border-slate-900 flex items-center justify-center">
          <X className="w-2.5 h-2.5" />
        </span>
      )
    }
    if (kind === 'follow') {
      return (
        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-indigo-500 text-white border-2 border-white dark:border-slate-900 flex items-center justify-center">
          <UserPlus className="w-2.5 h-2.5" />
        </span>
      )
    }
    if (kind === 'like') {
      return (
        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-rose-500 text-white border-2 border-white dark:border-slate-900 flex items-center justify-center">
          <Heart className="w-2.5 h-2.5 fill-current" />
        </span>
      )
    }
    return (
      <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-sky-500 text-white border-2 border-white dark:border-slate-900 flex items-center justify-center">
        <MessageCircle className="w-2.5 h-2.5" />
      </span>
    )
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Notifications Activity Bar"
      className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-[60px] sm:top-[calc(100%+10px)] sm:w-[410px] z-50 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-[0_24px_60px_rgba(15,23,42,0.2)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72)] overflow-hidden flex flex-col max-h-[76vh]"
    >
      {/* Top Header */}
      <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-white/95 dark:bg-slate-900/95">
        <h2 className="text-[15px] font-bold text-slate-900 dark:text-white tracking-tight">
          Notifications
        </h2>

        <div className="flex items-center gap-1.5 shrink-0">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => onMarkRead(allItems.map((i) => i.id))}
              aria-label="Mark all read"
              title="Mark all read"
              className="p-1.5 rounded-lg text-[#0072FF] hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer transition-colors"
            >
              <CheckCheck className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose()
              nav('/notifications', { state: { from: window.location.pathname } })
            }}
            aria-label="Open notifications full screen"
            className="p-1.5 rounded-lg text-slate-700 dark:text-slate-200 bg-slate-100/90 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Notifications List */}
      <div className="overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
        {visibleItems.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
              <BellOff className="w-5 h-5" />
            </div>
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              No notifications
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100/80 dark:divide-slate-800/60">
            {visibleItems.map((item) => {
                  const isPendingInvite =
                    item.kind === 'trip_invite' && item.invite?.status === 'pending'
                  const isBusyInvite = item.invite && respondingId === item.invite.id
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
                      onClick={() => handleRowOpen(item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleRowOpen(item)
                        }
                      }}
                      className={`px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                        !item.isRead
                          ? 'bg-blue-50/45 dark:bg-blue-950/20 hover:bg-blue-50/75 dark:hover:bg-blue-950/35'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      {/* Unread Dot + Avatar */}
                      <div className="relative shrink-0 flex items-center gap-2">
                        {!item.isRead && (
                          <span
                            aria-hidden="true"
                            className="w-1.5 h-1.5 rounded-full bg-[#0095F6] shrink-0"
                          />
                        )}
                        <div className="relative w-10 h-10">
                          <img
                            src={item.actorAvatar || DEFAULT_PROFILE_AVATAR}
                            alt={item.actorName}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.src = DEFAULT_PROFILE_AVATAR
                            }}
                            className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                          />
                          {renderBadgeIcon(item.kind)}
                        </div>
                      </div>

                      {/* Text & Action Controls */}
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] leading-snug text-slate-800 dark:text-slate-100">
                          <span className="font-semibold text-slate-950 dark:text-white">
                            {item.actorName}
                          </span>{' '}
                          <span className="text-slate-600 dark:text-slate-300">
                            {item.message}
                          </span>{' '}
                          <span className="text-slate-400 dark:text-slate-500 text-xs tabular-nums">
                            {formatInstagramShortTime(new Date(item.timestampMs).toISOString())}
                          </span>
                        </p>

                        {item.previewText && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {item.previewText}
                          </p>
                        )}

                        {isPendingInvite && item.invite && (
                          <div
                            className="flex items-center gap-2 mt-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={Boolean(isBusyInvite)}
                              onClick={() =>
                                void handleRespondInvite(item.invite!, 'accepted', item.id)
                              }
                              className="min-h-[32px] px-3 rounded-lg bg-[#0072FF] hover:bg-[#005FD6] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 transition-colors"
                            >
                              {isBusyInvite ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Check className="w-3 h-3" />
                              )}
                              <span>Join Trip</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(isBusyInvite)}
                              onClick={() =>
                                void handleRespondInvite(item.invite!, 'declined', item.id)
                              }
                              className="min-h-[32px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 transition-colors"
                            >
                              <X className="w-3 h-3" />
                              <span>Decline</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Right Accessory: Follow-back OR Cover Thumbnail */}
                      {item.kind === 'follow' && item.followUser ? (
                        <button
                          type="button"
                          disabled={busyFollowUid === item.followUser.uid}
                          onClick={(e) => void handleToggleFollowBack(item.followUser!, e)}
                          className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold shrink-0 cursor-pointer inline-flex items-center gap-1 transition-colors ${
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
                      ) : item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt="Activity preview"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.src = DESTINATION_COVERS.defaultMountain
                          }}
                          className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : null}
                    </div>
                  )
                })}
          </div>
        )}
      </div>
    </div>
  )
}
