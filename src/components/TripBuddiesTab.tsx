import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Check,
  Clock,
  Contact,
  Crown,
  Loader2,
  Search,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { pickDeviceContactsWithPermission } from '../lib/permissions'
import { isFirebaseAccountEligibleForFirestore } from '../lib/userSync'
import {
  cancelTripBuddyInvite,
  searchTravelMateAccounts,
  sendTripBuddyInvite,
  subscribeToSharedTripMembers,
  subscribeToTripBuddies,
  type SharedTripMember,
  type TravelerBuddyAccount,
  type TripBuddyInvite,
} from '../lib/tripBuddies'

interface TripBuddiesTabProps {
  trip: any
  isOngoing?: boolean
  onToast?: (msg: string) => void
  onCountChange?: (count: number) => void
}

function getInitials(name: string): string {
  const parts = String(name || 'T').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'T'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function AvatarBadge({ name, url }: { name: string; url?: string }) {
  const [imgErr, setImgErr] = useState(false)
  if (url && !imgErr) {
    return (
      <img
        src={url}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgErr(true)}
        className="w-10 h-10 rounded-full object-cover border border-[#E6EAF2] dark:border-slate-700 shrink-0"
      />
    )
  }
  return (
    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white font-bold text-xs flex items-center justify-center shrink-0">
      {getInitials(name)}
    </div>
  )
}

export default function TripBuddiesTab({
  trip,
  isOngoing = false,
  onToast,
  onCountChange,
}: TripBuddiesTabProps) {
  const nav = useNavigate()
  const { user, firebaseUser } = useAuth()
  const tripId = String(trip?.sourceTripId || trip?.id || trip?.destination || 'trip')

  const [searchQuery, setSearchQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [accounts, setAccounts] = useState<TravelerBuddyAccount[]>([])
  const [invites, setInvites] = useState<TripBuddyInvite[]>([])
  const [members, setMembers] = useState<SharedTripMember[]>([])
  const [invitingUid, setInvitingUid] = useState<string | null>(null)
  const [cancelingId, setCancelingId] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const isVerifiedAccount = isFirebaseAccountEligibleForFirestore(firebaseUser)

  useEffect(() => {
    if (!isVerifiedAccount || !user?.uid) {
      setInvites([])
      setMembers([])
      onCountChange?.(0)
      return
    }
    const unsubInvites = subscribeToTripBuddies(
      tripId,
      user.uid,
      (list) => setInvites(list),
      (err) => {
        console.error('Failed to listen for trip buddies:', err)
      }
    )
    const unsubMembers = subscribeToSharedTripMembers(tripId, user.uid, (list) => {
      setMembers(list)
    })
    return () => {
      unsubInvites()
      unsubMembers()
    }
  }, [tripId, user?.uid, isVerifiedAccount])

  // Keep parent badge count synced with the union of members and invites
  const roster = useMemo(() => {
    const map = new Map<
      string,
      {
        uid: string
        fullName: string
        username: string
        avatarUrl?: string
        role: 'owner' | 'buddy'
        status: 'joined' | 'pending' | 'declined'
        invite?: TripBuddyInvite
      }
    >()

    for (const m of members) {
      map.set(m.uid, {
        uid: m.uid,
        fullName: m.fullName,
        username: m.username,
        avatarUrl: m.avatarUrl,
        role: m.role,
        status: m.status,
      })
    }

    for (const inv of invites) {
      const isViewerRecipient = inv.recipientUid === user?.uid
      const peerUid = isViewerRecipient ? inv.senderUid : inv.recipientUid
      const peerName = isViewerRecipient ? inv.senderName : inv.recipientName
      const peerUsername = isViewerRecipient ? inv.senderUsername : inv.recipientUsername
      const peerAvatar = isViewerRecipient ? inv.senderAvatarUrl : inv.recipientAvatarUrl
      const mappedStatus: 'joined' | 'pending' | 'declined' =
        inv.status === 'accepted' ? 'joined' : inv.status === 'declined' ? 'declined' : 'pending'

      const existing = map.get(peerUid)
      if (existing) {
        map.set(peerUid, {
          ...existing,
          invite: inv,
          status:
            existing.role === 'owner'
              ? 'joined'
              : mappedStatus === 'joined' || existing.status === 'joined'
                ? 'joined'
                : existing.status,
        })
      } else {
        map.set(peerUid, {
          uid: peerUid,
          fullName: peerName,
          username: peerUsername,
          avatarUrl: peerAvatar,
          role: isViewerRecipient ? 'owner' : 'buddy',
          status: isViewerRecipient ? 'joined' : mappedStatus,
          invite: inv,
        })
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.role !== b.role) return a.role === 'owner' ? -1 : 1
      const rank = (s: string) => (s === 'joined' ? 0 : s === 'pending' ? 1 : 2)
      return rank(a.status) - rank(b.status) || a.fullName.localeCompare(b.fullName)
    })
  }, [members, invites, user?.uid])

  const joinedRoster = useMemo(
    () => roster.filter((r) => r.status === 'joined' && r.uid !== user?.uid),
    [roster, user?.uid]
  )
  const pendingRoster = useMemo(
    () => roster.filter((r) => r.status === 'pending' && r.uid !== user?.uid),
    [roster, user?.uid]
  )
  const declinedRoster = useMemo(
    () => roster.filter((r) => r.status === 'declined' && r.uid !== user?.uid),
    [roster, user?.uid]
  )

  useEffect(() => {
    onCountChange?.(joinedRoster.length + pendingRoster.length)
  }, [joinedRoster.length, pendingRoster.length, onCountChange])

  // Search all discoverable TravelMate accounts immediately (no Contacts permission gate)
  useEffect(() => {
    if (!isVerifiedAccount || !user?.uid) {
      setAccounts([])
      return
    }
    let cancelled = false
    const timer = setTimeout(async () => {
      setSearching(true)
      setErrorMsg(null)
      try {
        const found = await searchTravelMateAccounts(searchQuery, user.uid)
        if (!cancelled) setAccounts(found)
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err?.message || 'Could not search TravelMate accounts right now.')
        }
      } finally {
        if (!cancelled) setSearching(false)
      }
    }, 220)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [searchQuery, user?.uid, isVerifiedAccount])

  const rosterByUid = useMemo(() => {
    const map = new Map<string, (typeof roster)[number]>()
    roster.forEach((entry) => map.set(entry.uid, entry))
    return map
  }, [roster])

  const handleAddBuddy = async (account: TravelerBuddyAccount) => {
    if (invitingUid) return
    setInvitingUid(account.uid)
    setErrorMsg(null)
    try {
      await sendTripBuddyInvite({
        trip,
        isOngoing,
        recipient: account,
      })
      onToast?.(`Trip invite sent to ${account.fullName} (@${account.username})`)
    } catch (err: any) {
      const msg = err?.message || 'Unable to invite buddy.'
      setErrorMsg(msg)
      onToast?.(msg)
    } finally {
      setInvitingUid(null)
    }
  }

  const handleCancelInvite = async (invite: TripBuddyInvite) => {
    if (cancelingId) return
    setCancelingId(invite.id)
    try {
      await cancelTripBuddyInvite(invite.id, invite.tripId, invite.recipientUid)
      onToast?.(`Removed invite for ${invite.recipientName}`)
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not cancel invite.')
    } finally {
      setCancelingId(null)
    }
  }

  const handlePickContacts = () => {
    void pickDeviceContactsWithPermission().then((res) => {
      if (res.contacts.length > 0 && res.contacts[0].email) {
        setSearchQuery(res.contacts[0].email)
      } else if (res.contacts.length > 0 && res.contacts[0].name) {
        setSearchQuery(res.contacts[0].name)
      } else if (res.granted && !res.supported) {
        onToast?.('Device contact picker is unavailable here — search any TravelMate account below.')
      }
    })
  }

  if (!firebaseUser || !isVerifiedAccount) {
    return (
      <div className="rounded-[1.5rem] bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-6 text-center space-y-3 shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-[#0072FF] flex items-center justify-center mx-auto">
          <Users className="w-6 h-6" />
        </div>
        <h3 className="font-bold text-base text-[#1A1D29] dark:text-white">
          Sign in to Add Trip Buddies
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
          Log in with a TravelMate account to invite other registered travelers to this{' '}
          {isOngoing ? 'ongoing' : 'completed'} journey and send them real-time trip notifications.
        </p>
        <button
          type="button"
          onClick={() => nav('/login')}
          className="px-5 py-2.5 rounded-full bg-[#0072FF] hover:bg-[#0060D6] text-white text-xs font-bold cursor-pointer transition-colors"
        >
          Sign In to TravelMate
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {trip?.sharedFromName && (
        <div className="rounded-2xl bg-blue-50/90 dark:bg-blue-950/35 border border-blue-200 dark:border-blue-800/60 px-4 py-3 flex items-center gap-3">
          <UserCheck className="w-4 h-4 text-[#0072FF] shrink-0" />
          <p className="text-xs text-slate-700 dark:text-slate-200">
            Shared trip created by <span className="font-bold">{trip.sharedFromName}</span> — synced with everyone on this journey.
          </p>
        </div>
      )}

      {/* Search & Invite TravelMate Users */}
      <div className="rounded-[1.5rem] bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-bold text-sm sm:text-base text-[#1A1D29] dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0072FF]" />
              <span>Add TravelMate Buddies</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              Invite any TravelMate account holder. They&apos;ll get a notification to join or decline, and accepted buddies access this same trip &amp; full itinerary.
            </p>
          </div>
          <button
            type="button"
            onClick={handlePickContacts}
            title="Find from phone contacts"
            className="min-h-[34px] px-3 rounded-xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-[#0072FF] inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            <Contact className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Contacts</span>
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by @username, name, or buddy email..."
            className="w-full min-h-[44px] pl-10 pr-9 rounded-2xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-sm text-slate-900 dark:text-white outline-none focus:border-[#0072FF]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="w-7 h-7 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 px-3 py-2 text-xs text-red-600 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {searching ? (
          <div className="py-5 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-[#0072FF]" />
            <span>Searching TravelMate accounts...</span>
          </div>
        ) : accounts.length === 0 ? (
          <div className="rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/60 border border-dashed border-[#E6EAF2] dark:border-slate-700 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
            {searchQuery.trim()
              ? `No TravelMate account found for "${searchQuery.trim()}". Ask your buddy to sign up on TravelMate or enter their exact email / @username.`
              : 'No other discoverable TravelMate accounts yet. Search by exact email address or @username to invite a friend.'}
          </div>
        ) : (
          <div className="space-y-2 max-h-[300px] overflow-y-auto pr-0.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {searchQuery.trim() ? 'Matching TravelMate Accounts' : 'TravelMate Travelers'}
            </div>
            {accounts.map((account) => {
              const memberEntry = rosterByUid.get(account.uid)
              const isInviting = invitingUid === account.uid
              const isJoined = memberEntry?.status === 'joined'
              const isPending = memberEntry?.status === 'pending'
              const isDeclined = memberEntry?.status === 'declined'

              return (
                <div
                  key={account.uid}
                  className="p-3 rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/70 border border-[#E6EAF2] dark:border-slate-700 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => nav(`/user/${encodeURIComponent(account.uid)}`)}
                    className="flex items-center gap-3 min-w-0 text-left cursor-pointer flex-1"
                  >
                    <AvatarBadge name={account.fullName} url={account.avatarUrl} />
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-[#1A1D29] dark:text-white truncate">
                        {account.fullName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        @{account.username}
                        {account.location ? ` · ${account.location}` : ''}
                      </div>
                    </div>
                  </button>

                  {isJoined ? (
                    <span className="px-3 py-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1 shrink-0">
                      <Check className="w-3.5 h-3.5" />
                      <span>{memberEntry?.role === 'owner' ? 'Creator' : 'Joined'}</span>
                    </span>
                  ) : isPending ? (
                    <span className="px-3 py-1.5 rounded-full bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1 shrink-0">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Pending</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isInviting}
                      onClick={() => void handleAddBuddy(account)}
                      className="px-3.5 py-2 rounded-full bg-[#0072FF] hover:bg-[#0060D6] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0 transition-colors"
                    >
                      {isInviting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserPlus className="w-3.5 h-3.5" />
                      )}
                      <span>{isDeclined ? 'Re-invite' : 'Add Buddy'}</span>
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Trip Buddies & Roster */}
      <div className="rounded-[1.5rem] bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm sm:text-base text-[#1A1D29] dark:text-white">
            Trip Buddies ({joinedRoster.length})
          </h3>
          {pendingRoster.length > 0 && (
            <span className="px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[11px] font-bold">
              {pendingRoster.length} Pending
            </span>
          )}
        </div>

        {joinedRoster.length === 0 && pendingRoster.length === 0 && declinedRoster.length === 0 ? (
          <div className="rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/50 border border-dashed border-[#E6EAF2] dark:border-slate-700 p-5 text-center text-xs text-slate-500 dark:text-slate-400">
            No buddies added to this journey yet. Search any TravelMate account above to invite them.
          </div>
        ) : (
          <div className="space-y-2.5">
            {joinedRoster.map((member) => (
              <div
                key={member.uid}
                className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/50 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => nav(`/user/${encodeURIComponent(member.uid)}`)}
                  className="flex items-center gap-3 min-w-0 text-left cursor-pointer flex-1"
                >
                  <AvatarBadge name={member.fullName} url={member.avatarUrl} />
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[#1A1D29] dark:text-white truncate flex items-center gap-1.5">
                      <span className="truncate">{member.fullName}</span>
                      {member.role === 'owner' && (
                        <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{member.username} · {member.role === 'owner' ? 'Trip Creator' : `Joined ${isOngoing ? 'Ongoing Journey' : 'Completed Trip'}`}
                    </div>
                  </div>
                </button>
                <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold shrink-0">
                  Synced ✓
                </span>
              </div>
            ))}

            {pendingRoster.map((member) => (
              <div
                key={member.uid}
                className="p-3 rounded-2xl bg-[#F8FAFF] dark:bg-slate-800/60 border border-[#E6EAF2] dark:border-slate-700 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => nav(`/user/${encodeURIComponent(member.uid)}`)}
                  className="flex items-center gap-3 min-w-0 text-left cursor-pointer flex-1"
                >
                  <AvatarBadge name={member.fullName} url={member.avatarUrl} />
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[#1A1D29] dark:text-white truncate">
                      {member.fullName}
                    </div>
                    <div className="text-xs text-amber-600 dark:text-amber-400 truncate">
                      @{member.username} · Waiting to join or decline
                    </div>
                  </div>
                </button>
                {member.invite && member.invite.senderUid === user?.uid && (
                  <button
                    type="button"
                    disabled={cancelingId === member.invite.id}
                    onClick={() => void handleCancelInvite(member.invite!)}
                    className="px-3 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-red-500 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {cancelingId === member.invite.id ? 'Removing...' : 'Cancel'}
                  </button>
                )}
              </div>
            ))}

            {declinedRoster.map((member) => (
              <div
                key={member.uid}
                className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <AvatarBadge name={member.fullName} url={member.avatarUrl} />
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-700 dark:text-slate-200 truncate">
                      {member.fullName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{member.username} · Declined invite
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={invitingUid === member.uid}
                  onClick={() =>
                    void handleAddBuddy({
                      uid: member.uid,
                      fullName: member.fullName,
                      username: member.username,
                      avatarUrl: member.avatarUrl,
                    })
                  }
                  className="px-3 py-1.5 rounded-full bg-[#0072FF] hover:bg-[#0060D6] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                >
                  Re-invite
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
