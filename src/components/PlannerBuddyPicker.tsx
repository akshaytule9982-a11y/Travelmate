import { useEffect, useState } from 'react'
import { Check, Loader2, Search, UserPlus, Users, X } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { isFirebaseAccountEligibleForFirestore } from '../lib/userSync'
import { searchTravelMateAccounts, type TravelerBuddyAccount } from '../lib/tripBuddies'

interface PlannerBuddyPickerProps {
  selectedBuddies: TravelerBuddyAccount[]
  onChange: (next: TravelerBuddyAccount[]) => void
  compact?: boolean
}

function getInitials(name: string): string {
  const parts = String(name || 'T').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'T'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

export default function PlannerBuddyPicker({
  selectedBuddies,
  onChange,
  compact = false,
}: PlannerBuddyPickerProps) {
  const { user, firebaseUser } = useAuth()
  const isVerified = isFirebaseAccountEligibleForFirestore(firebaseUser)
  const [expanded, setExpanded] = useState(selectedBuddies.length > 0 || !compact)
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [candidates, setCandidates] = useState<TravelerBuddyAccount[]>([])

  useEffect(() => {
    if (!expanded || !isVerified || !user?.uid) {
      setCandidates([])
      return
    }
    let cancelled = false
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const found = await searchTravelMateAccounts(query, user.uid)
        if (!cancelled) setCandidates(found)
      } catch {
        if (!cancelled) setCandidates([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 220)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [expanded, query, user?.uid, isVerified])

  const toggleBuddy = (acct: TravelerBuddyAccount) => {
    const exists = selectedBuddies.some((b) => b.uid === acct.uid)
    if (exists) {
      onChange(selectedBuddies.filter((b) => b.uid !== acct.uid))
    } else {
      onChange([...selectedBuddies, acct])
    }
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Users className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
          <div className="text-left min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span>Invite Travel Buddies</span>
              {selectedBuddies.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[11px] font-bold tabular-nums">
                  {selectedBuddies.length}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {selectedBuddies.length > 0
                ? `Selected: ${selectedBuddies.map((b) => b.fullName).join(', ')}`
                : 'Send a trip notification so friends can join or decline'}
            </p>
          </div>
        </div>
        <span className="text-xs font-semibold text-sky-600 dark:text-sky-400 shrink-0">
          {expanded ? 'Hide' : 'Add'}
        </span>
      </button>

      {selectedBuddies.length > 0 && (
        <div className="px-4 sm:px-5 pb-3 flex flex-wrap gap-1.5">
          {selectedBuddies.map((b) => (
            <button
              key={b.uid}
              type="button"
              onClick={() => toggleBuddy(b)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 text-xs font-semibold text-sky-800 dark:text-sky-200 cursor-pointer"
            >
              <span>{b.fullName}</span>
              <X className="w-3 h-3" />
            </button>
          ))}
        </div>
      )}

      {expanded && (
        <div className="px-4 sm:px-5 pb-4 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
          {!isVerified ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Sign in with a verified TravelMate account to invite buddies to this trip.
            </p>
          ) : (
            <>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search TravelMate buddies by @username, name, or email..."
                  className="w-full min-h-[40px] pl-9 pr-8 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm outline-none focus:border-sky-500"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="w-6 h-6 rounded-full text-slate-400 hover:text-slate-600 flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {loading ? (
                <div className="py-3 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
                  <span>Finding TravelMate accounts...</span>
                </div>
              ) : candidates.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-2">
                  {query.trim()
                    ? `No TravelMate user found for "${query.trim()}".`
                    : 'No other TravelMate accounts found yet.'}
                </p>
              ) : (
                <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-0.5">
                  {candidates.map((acct) => {
                    const selected = selectedBuddies.some((b) => b.uid === acct.uid)
                    return (
                      <button
                        key={acct.uid}
                        type="button"
                        onClick={() => toggleBuddy(acct)}
                        className={`w-full p-2.5 rounded-xl border flex items-center justify-between gap-2.5 text-left cursor-pointer transition-colors ${
                          selected
                            ? 'bg-sky-50/90 dark:bg-sky-950/35 border-sky-300 dark:border-sky-700'
                            : 'bg-slate-50/70 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {acct.avatarUrl ? (
                            <img
                              src={acct.avatarUrl}
                              alt={acct.fullName}
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-sky-400 to-blue-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                              {getInitials(acct.fullName)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {acct.fullName}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              @{acct.username}
                              {acct.location ? ` · ${acct.location}` : ''}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 shrink-0 ${
                            selected
                              ? 'bg-sky-600 text-white'
                              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {selected ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Selected</span>
                            </>
                          ) : (
                            <>
                              <UserPlus className="w-3 h-3" />
                              <span>Select</span>
                            </>
                          )}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
