import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useState, useEffect } from 'react'
import { Plus, Trash2, Sparkles, Camera, Film, Globe, X, BookOpen } from 'lucide-react'
import TripWeatherWidget from '../components/TripWeatherWidget'
import TripCurrencyConverter from '../components/TripCurrencyConverter'
import TripExpensesChart from '../components/TripExpensesChart'
import TripPackingList from '../components/TripPackingList'
import TripMap from '../components/TripMap'
import TripPhotosTab from '../components/TripPhotosTab'
import TripNearbyTab from '../components/TripNearbyTab'
import TripBuddiesTab from '../components/TripBuddiesTab'
import AddExpenseModal from '../components/AddExpenseModal'
import TripDetailScreen from '../components/TripDetailScreen'
import {
  TripExpenseItem,
  ExpenseCategoryKey,
  EXPENSE_CATEGORIES,
  generateExpensesWithTravelAI,
  loadTripExpenses,
  saveTripExpenses
} from '../types/tripExpense'
import { TRIP_REGISTRY, findTripRegistryMeta, type TripRegistryItem } from '../data/tripRegistry'
import TripOverviewSummary, { type VisitorAuthorInfo } from '../components/TripOverviewSummary'
import { DESTINATION_COVERS, resolveTripCoverImage } from '../lib/destinationCovers'
import { exportTripToPDF } from '../utils/exportTripPDF'
import { supabase } from '../lib/supabase'
import {
  addAcceptedTripToStorage,
  buildPostDraftFromTrip,
  completeOngoingTripInStorage,
  loadUnifiedOngoingTrips,
  updateTripInStorage,
} from '../lib/tripStorage'
import { useAuth } from '../hooks/useAuth'
import { isFirebaseAccountEligibleForFirestore } from '../lib/userSync'
import {
  resolveRemoteTripById,
  subscribeToSharedTripMembers,
  subscribeToTripBuddies,
} from '../lib/tripBuddies'

const STORAGE_KEYS = [
  'travelmate_completed_trips',
  'travelmate_ongoing_trips',
  'travelmate_trips',
  'polar_trips',
  'travelmate_user_trips',
]

function findStoredUserTrip(tripId: string): any | null {
  const target = tripId.trim().toLowerCase()
  if (!target) return null
  for (const key of STORAGE_KEYS) {
    try {
      const raw = localStorage.getItem(key)
      const arr = raw ? JSON.parse(raw) : []
      if (!Array.isArray(arr)) continue
      const match = arr.find((item: any) => {
        const idMatch = item?.id !== undefined && String(item.id).trim().toLowerCase() === target
        const destMatch = item?.destination && String(item.destination).trim().toLowerCase() === target
        const titleMatch = item?.title && String(item.title).trim().toLowerCase() === target
        return idMatch || destMatch || titleMatch
      })
      if (match) return match
    } catch {}
  }
  return null
}

function isUuid(val?: string): boolean {
  return Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val))
}

function buildVisitedShowcaseTrip(
  decodedId: string,
  visitedTrip: any,
  registryMeta: TripRegistryItem | null
): any {
  const daysCount = Math.max(
    1,
    Number(visitedTrip?.daysCount || visitedTrip?.days || registryMeta?.days || 3)
  )
  const destination = String(
    visitedTrip?.destination || registryMeta?.destination || registryMeta?.title || decodedId || 'Destination'
  ).trim()
  const title = String(visitedTrip?.title || registryMeta?.title || `${destination} Journey`).trim()
  const routeSummary = String(
    visitedTrip?.routeSummary || visitedTrip?.route || registryMeta?.route || destination
  ).trim()
  const routeParts = routeSummary
    .split(/→|->|-/)
    .map((s: string) => s.trim())
    .filter(Boolean)

  const itinerary =
    Array.isArray(visitedTrip?.itinerary) && visitedTrip.itinerary.length > 0
      ? visitedTrip.itinerary
      : registryMeta?.itineraryWeather && registryMeta.itineraryWeather.length > 0
        ? registryMeta.itineraryWeather.map((d) => ({
            day: d.day,
            title: d.route,
            route: d.route,
            distanceKm: Math.round((visitedTrip?.totalDistanceKm || registryMeta.totalDistanceKm || 0) / Math.max(1, registryMeta.itineraryWeather.length)),
            cost: Math.round((visitedTrip?.totalBudgetInr || registryMeta.totalBudgetInr || 25000) / Math.max(1, registryMeta.itineraryWeather.length)),
            activities: [`Wear: ${d.wear}`, `Weather: ${d.temp} · ${d.cond}`],
            tip: d.cond,
          }))
        : Array.from({ length: daysCount }, (_, i) => {
            const stopLabel = routeParts[i] || routeParts[routeParts.length - 1] || destination
            return {
              day: i + 1,
              title: `Day ${i + 1} · ${stopLabel}`,
              route: routeSummary,
              distanceKm: Math.round(Number(visitedTrip?.totalDistanceKm || 0) / daysCount),
              cost: Math.round(Number(visitedTrip?.totalBudgetInr || visitedTrip?.totalBudget || 25000) / daysCount),
              activities: [`Explored ${stopLabel}`],
              tip: '',
            }
          })

  const totalBudget = Number(
    visitedTrip?.totalBudgetInr || visitedTrip?.totalBudget || registryMeta?.totalBudgetInr || 25000
  )
  const totalDistanceKm = Number(
    visitedTrip?.totalDistanceKm || registryMeta?.totalDistanceKm || 0
  )

  return {
    ...(registryMeta || {}),
    ...(visitedTrip || {}),
    id: String(visitedTrip?.id || registryMeta?.id || decodedId),
    title,
    destination,
    country: visitedTrip?.country || registryMeta?.country || 'India',
    stateOrRegion: visitedTrip?.stateOrRegion || registryMeta?.stateOrRegion || destination,
    flag: visitedTrip?.flag || registryMeta?.flag || '🌍',
    isInternational:
      typeof visitedTrip?.isInternational === 'boolean'
        ? visitedTrip.isInternational
        : Boolean(registryMeta?.isInternational),
    routeSummary,
    route: routeSummary,
    description:
      visitedTrip?.description ||
      registryMeta?.description ||
      `${daysCount}-day journey across ${routeSummary}.`,
    daysCount,
    totalBudget,
    totalBudgetInr: totalBudget,
    totalDistanceKm,
    coverImage:
      visitedTrip?.coverImage ||
      (Array.isArray(visitedTrip?.photos) && visitedTrip.photos[0]) ||
      registryMeta?.coverImage,
    photos: Array.isArray(visitedTrip?.photos) ? visitedTrip.photos : [],
    stops: visitedTrip?.stops || registryMeta?.stops || [],
    itinerary,
    expenses: visitedTrip?.expenses || registryMeta?.defaultExpenses,
    status: 'Completed',
  }
}

export default function TripDetail() {
  const nav = useNavigate()
  const location = useLocation()
  const { user, firebaseUser } = useAuth()
  const { id = 'kedarnath', tab } = useParams()
  const decodedId = decodeURIComponent(id || 'kedarnath')
  const navState = (location.state as {
    trip?: any
    visitedTrip?: any
    visitorAuthor?: VisitorAuthorInfo
    isVisitorView?: boolean
    fromProfile?: boolean
    fromHome?: boolean
    fromPath?: string
    fromStory?: string
  } | null) || null
  const activeTab = tab || 'overview'

  const isVisitorView = Boolean(
    navState?.isVisitorView || navState?.visitedTrip || navState?.visitorAuthor
  )

  const exactRegistryKey = decodedId.trim().toLowerCase()
  const exactRegistryTrip: TripRegistryItem | null = TRIP_REGISTRY[exactRegistryKey] || null

  const resolveInitialUserTrip = () => {
    if (isVisitorView) return null
    if (exactRegistryTrip) return null
    if (navState?.trip) {
      const stateId = String(navState.trip?.id || '').trim().toLowerCase()
      if (!stateId || stateId === exactRegistryKey || stateId.startsWith('trip_') || stateId.startsWith('grid_')) {
        return navState.trip
      }
      return navState.trip
    }
    return findStoredUserTrip(decodedId)
  }

  const [customTrip, setCustomTrip] = useState<any | null>(resolveInitialUserTrip)
  const [loadingRemoteTrip, setLoadingRemoteTrip] = useState<boolean>(() => {
    if (isVisitorView || exactRegistryTrip || resolveInitialUserTrip()) return false
    return isUuid(decodedId) || Boolean(firebaseUser)
  })
  const [tripCopySaved, setTripCopySaved] = useState<boolean>(() => {
    if (!isVisitorView) return false
    const sourceKey = String(navState?.visitedTrip?.id || decodedId).toLowerCase()
    return loadUnifiedOngoingTrips().some(
      (t: any) => String(t?.copiedFromId || '').toLowerCase() === sourceKey
    )
  })

  useEffect(() => {
    if (isVisitorView) {
      setLoadingRemoteTrip(false)
      return
    }
    const resolved = resolveInitialUserTrip()
    setCustomTrip(resolved)
    if (exactRegistryTrip || resolved) {
      setLoadingRemoteTrip(false)
      return
    }
    let cancelled = false
    setLoadingRemoteTrip(true)

    const loadRemote = async () => {
      // 1. Check Firestore (user's synced trips and sharedTrips) so notification/cross-device links always work
      if (isFirebaseAccountEligibleForFirestore(firebaseUser) && user?.uid) {
        const remote = await resolveRemoteTripById(decodedId, user.uid)
        if (!cancelled && remote) {
          setCustomTrip(remote)
          setLoadingRemoteTrip(false)
          return
        }
      }
      // 2. Fallback to Supabase if configured and UUID
      if (supabase && isUuid(decodedId)) {
        try {
          const { data } = await supabase
            .from('trips')
            .select('*')
            .eq('id', decodedId)
            .maybeSingle()
          if (!cancelled) {
            setCustomTrip(data || null)
            setLoadingRemoteTrip(false)
            return
          }
        } catch {}
      }
      if (!cancelled) setLoadingRemoteTrip(false)
    }

    void loadRemote()
    return () => {
      cancelled = true
    }
  }, [decodedId, navState?.trip, isVisitorView, firebaseUser, user?.uid])

  const registryMatch: TripRegistryItem | null =
    exactRegistryTrip || (!customTrip ? findTripRegistryMeta(decodedId) : null)
  const tripMeta: TripRegistryItem = registryMatch || TRIP_REGISTRY.kedarnath

  const [noteText, setNoteText] = useState<string>(() => {
    try {
      return localStorage.getItem(`travelmate_trip_notes_${tripMeta.id}`) || ''
    } catch {
      return ''
    }
  })
  const [noteSaved, setNoteSaved] = useState(false)
  const [aiSyncingExpenses, setAiSyncingExpenses] = useState(false)

  // User Expenses State tied to current trip ID
  const [expenses, setExpenses] = useState<TripExpenseItem[]>(() =>
    loadTripExpenses(tripMeta.id, tripMeta.defaultExpenses)
  )
  const [isAddExpenseModalOpen, setIsAddExpenseModalOpen] = useState(false)
  const [selectedFilterCategory, setSelectedFilterCategory] = useState<'all' | ExpenseCategoryKey>('all')
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [buddiesCount, setBuddiesCount] = useState<number>(0)

  // Keep local storage in sync whenever trip id changes
  useEffect(() => {
    setExpenses(loadTripExpenses(tripMeta.id, tripMeta.defaultExpenses))
    try {
      setNoteText(localStorage.getItem(`travelmate_trip_notes_${tripMeta.id}`) || '')
    } catch {
      setNoteText('')
    }
  }, [tripMeta.id])

  // Keep buddies badge count live for registry trips even before clicking Buddies tab
  useEffect(() => {
    if (isVisitorView || !isFirebaseAccountEligibleForFirestore(firebaseUser) || !user?.uid) {
      return
    }
    let memberUids = new Set<string>()
    let inviteUids = new Set<string>()
    const recompute = () => {
      const merged = new Set<string>()
      memberUids.forEach((u) => { if (u !== user.uid) merged.add(u) })
      inviteUids.forEach((u) => { if (u !== user.uid) merged.add(u) })
      setBuddiesCount(merged.size)
    }
    const unsubInv = subscribeToTripBuddies(tripMeta.id, user.uid, (list) => {
      inviteUids = new Set(
        list
          .filter((i) => i.status === 'accepted' || i.status === 'pending')
          .map((i) => (i.recipientUid === user.uid ? i.senderUid : i.recipientUid))
      )
      recompute()
    })
    const unsubMem = subscribeToSharedTripMembers(tripMeta.id, user.uid, (list) => {
      memberUids = new Set(
        list.filter((m) => m.status === 'joined' || m.status === 'pending').map((m) => m.uid)
      )
      recompute()
    })
    return () => {
      unsubInv()
      unsubMem()
    }
  }, [tripMeta.id, firebaseUser, user?.uid, isVisitorView])

  const [postPromptTrip, setPostPromptTrip] = useState<any | null>(null)

  const handleBack = () => {
    if (navState?.fromStory) {
      nav(`/stories/${encodeURIComponent(navState.fromStory)}`, { state: { from: '/home' } })
    } else if (navState?.fromHome) {
      nav(navState.fromPath || '/home')
    } else if (navState?.fromProfile) {
      nav('/profile')
    } else {
      nav('/trips')
    }
  }

  if (isVisitorView) {
    const visitedShowcaseTrip = buildVisitedShowcaseTrip(
      decodedId,
      navState?.visitedTrip || navState?.trip,
      registryMatch
    )
    const authorInfo: VisitorAuthorInfo = navState?.visitorAuthor || {
      name: 'Traveler',
    }
    return (
      <TripDetailScreen
        trip={visitedShowcaseTrip}
        isOngoing={false}
        isVisitorView={true}
        visitorAuthor={authorInfo}
        tripCopySaved={tripCopySaved}
        onSaveTripCopy={() => {
          if (tripCopySaved) return
          const copyId = `saved_${String(visitedShowcaseTrip.id).replace(/[^a-z0-9_-]/gi, '').slice(0, 24)}_${Date.now().toString(36)}`
          addAcceptedTripToStorage({
            ...visitedShowcaseTrip,
            id: copyId,
            status: 'Ongoing',
            copiedFromId: String(visitedShowcaseTrip.id),
            copiedFromAuthor: authorInfo.name,
            completedDays: [],
          })
          setTripCopySaved(true)
        }}
        onBack={handleBack}
      />
    )
  }

  if (!exactRegistryTrip && customTrip) {
    const customStatusLower = String(customTrip?.status || '').trim().toLowerCase()
    const isOngoing = customStatusLower !== 'completed'
    return (
      <>
        <TripDetailScreen
          trip={customTrip}
          isOngoing={isOngoing}
          initialTab={activeTab}
          onBack={handleBack}
          onUpdateTrip={(updated) => {
            setCustomTrip(updated)
            updateTripInStorage(updated)
          }}
          onDone={
            isOngoing
              ? () => {
                  const { completedTrip } = completeOngoingTripInStorage(customTrip)
                  setCustomTrip(completedTrip)
                  setPostPromptTrip(completedTrip)
                }
              : undefined
          }
        />

        {postPromptTrip && (
          <div
            className="fixed inset-0 z-[1250] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
            onClick={() => {
              setPostPromptTrip(null)
              handleBack()
            }}
          >
            <div
              className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl border border-[#E6EAF2] dark:border-slate-800 space-y-4 animate-in slide-in-from-bottom-4 duration-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Journey Completed
                    </div>
                    <h3 className="text-base font-extrabold text-[#1A1D29] dark:text-white truncate">
                      {postPromptTrip.title || postPromptTrip.destination || 'Completed Trip'}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPostPromptTrip(null)
                    handleBack()
                  }}
                  aria-label="Close"
                  className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Your trip highlight is now live on the <span className="font-semibold">TravelMate Globe</span> and automatically added to your <span className="font-semibold">Digital Travel Journal</span>.
              </p>

              <div className="grid grid-cols-1 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setPostPromptTrip(null)
                    nav('/trips')
                  }}
                  className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md hover:brightness-105 cursor-pointer"
                >
                  <Globe className="w-4 h-4" />
                  <span>View Highlight on Globe</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const targetId = String(postPromptTrip?.id || '')
                    setPostPromptTrip(null)
                    nav(
                      targetId
                        ? `/trips?tool=journals&tripId=${encodeURIComponent(targetId)}`
                        : '/trips?tool=journals'
                    )
                  }}
                  className="w-full py-3 px-4 rounded-2xl bg-[#0A0C12] dark:bg-slate-800 border border-slate-800 dark:border-slate-700 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm hover:brightness-110 cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 text-[#38BDF8]" />
                  <span>Open Travel Journal</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const draft = buildPostDraftFromTrip(postPromptTrip)
                    setPostPromptTrip(null)
                    nav('/create/post', {
                      state: {
                        initialPhotos: draft.initialPhotos,
                        location: draft.location,
                        caption: draft.caption,
                        hashtags: draft.hashtags,
                      },
                    })
                  }}
                  className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-[#00C6FF] to-[#0072FF] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md hover:brightness-105 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Post Photo Story</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const draft = buildPostDraftFromTrip(postPromptTrip)
                    setPostPromptTrip(null)
                    nav('/create?tab=reel', {
                      state: {
                        openModal: 'reel',
                        prefillTitle: draft.title,
                        prefillLocation: draft.location,
                        prefillCaption: draft.caption,
                        prefillPhotos: draft.initialPhotos,
                      },
                    })
                  }}
                  className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-rose-500 to-pink-600 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md hover:brightness-105 cursor-pointer"
                >
                  <Film className="w-4 h-4" />
                  <span>Post a Reel</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPostPromptTrip(null)
                    handleBack()
                  }}
                  className="w-full py-2.5 px-4 rounded-2xl bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Don&apos;t Post (Keep in Completed Trips)
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    )
  }

  if (!registryMatch && loadingRemoteTrip) {
    return (
      <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 flex items-center justify-center p-6 text-sm text-slate-500 dark:text-slate-400">
        Loading trip...
      </div>
    )
  }

  if (!registryMatch) {
    return (
      <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 flex flex-col items-center justify-center p-6 text-center space-y-3">
        <div className="text-lg font-bold text-slate-900 dark:text-white">Trip not found</div>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xs">
          This trip could not be loaded or may have been deleted.
        </p>
        <button
          type="button"
          onClick={handleBack}
          className="px-5 py-2.5 rounded-xl bg-[#0072FF] text-white text-sm font-semibold cursor-pointer"
        >
          Go Back
        </button>
      </div>
    )
  }

  const handleSyncExpensesWithAI = async () => {
    if (aiSyncingExpenses) return
    setAiSyncingExpenses(true)
    try {
      const aiItems = await generateExpensesWithTravelAI(tripMeta)
      if (aiItems.length > 0) {
        setExpenses(aiItems)
        saveTripExpenses(tripMeta.id, aiItems)
        setToastMessage(`✨ Synced ${aiItems.length} TravelAI expenses for ${tripMeta.title}`)
        setTimeout(() => setToastMessage(null), 3000)
      }
    } catch {
      setToastMessage('Could not reach TravelAI right now')
      setTimeout(() => setToastMessage(null), 2500)
    } finally {
      setAiSyncingExpenses(false)
    }
  }

  const tabs = [
    { id:'overview', label:'Overview' },
    { id:'itinerary', label:'Itinerary' },
    { id:'buddies', label:'Buddies' },
    { id:'map', label:'Map' },
    { id:'weather', label:'Weather' },
    { id:'packing', label:'Packing' },
    { id:'expenses', label:'Expenses' },
    { id:'photos', label:'Photos' },
    { id:'nearby', label:'Nearby' },
    { id:'notes', label:'Notes' },
  ]

  const handleSaveNotes = () => {
    try {
      localStorage.setItem(`travelmate_trip_notes_${tripMeta.id}`, noteText)
    } catch {}
    setNoteSaved(true)
    setTimeout(() => setNoteSaved(false), 2000)
  }

  // Expense calculations
  const totalBudget = tripMeta.totalBudgetInr
  const totalSpent = expenses.reduce((sum, item) => sum + item.amount, 0)
  const remainingBudget = totalBudget - totalSpent
  const percentUsed = Math.min(100, Math.round((totalSpent / totalBudget) * 100))
  const isOverBudget = totalSpent > totalBudget

  const categoryTotals: Partial<Record<ExpenseCategoryKey, number>> = expenses.reduce((acc, item) => {
    acc[item.category] = (acc[item.category] || 0) + item.amount
    return acc
  }, {} as Partial<Record<ExpenseCategoryKey, number>>)

  const handleAddExpense = (newExpData: Omit<TripExpenseItem, 'id' | 'createdAt'>) => {
    const newExpense: TripExpenseItem = {
      ...newExpData,
      id: `exp-${Date.now()}`,
      createdAt: Date.now()
    }
    const updated = [newExpense, ...expenses]
    setExpenses(updated)
    saveTripExpenses(tripMeta.id, updated)

    setToastMessage(`✓ Added ₹${newExpense.amount.toLocaleString('en-IN')} for "${newExpense.title}"`)
    setTimeout(() => setToastMessage(null), 3000)
  }

  const handleDeleteExpense = (expenseId: string) => {
    const target = expenses.find(e => e.id === expenseId)
    const updated = expenses.filter(e => e.id !== expenseId)
    setExpenses(updated)
    saveTripExpenses(tripMeta.id, updated)

    if (target) {
      setToastMessage(`Removed ₹${target.amount.toLocaleString('en-IN')}`)
      setTimeout(() => setToastMessage(null), 2500)
    }
  }

  const filteredExpenses = selectedFilterCategory === 'all'
    ? expenses
    : expenses.filter(e => e.category === selectedFilterCategory)

  const totalDistanceKm =
    tripMeta.totalDistanceKm ||
    (tripMeta.stops && tripMeta.stops.length > 0
      ? tripMeta.stops[tripMeta.stops.length - 1].km
      : 0)

  return (
    <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-200">
      {/* Toast Alert Notification */}
      {toastMessage && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-[#1A1D29] text-white px-4 py-2.5 rounded-full text-xs font-semibold shadow-xl border border-[#232B42] flex items-center gap-2 animate-in fade-in slide-in-from-top-4 duration-200">
          <span>💰</span>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Banner */}
      <div className="h-72 bg-slate-900 relative overflow-hidden transition-all duration-300">
        <img
          src={resolveTripCoverImage(tripMeta)}
          alt={tripMeta.title}
          referrerPolicy="no-referrer"
          onError={e => {
            ;(e.currentTarget as HTMLImageElement).src = DESTINATION_COVERS.defaultMountain
          }}
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent" />

        {/* Back button and Trip Classification Pill */}
        <div className="absolute top-4 left-4 right-4 flex items-center justify-between z-10">
          <button
            onClick={handleBack}
            className="w-9 h-9 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-black/70 transition-colors cursor-pointer backdrop-blur-xs"
          >
            ←
          </button>

          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-full bg-blue-600/90 text-white text-xs font-bold shadow-md backdrop-blur-xs flex items-center gap-1.5 border border-blue-400/30">
              <span>{tripMeta.flag}</span>
              <span>
                {tripMeta.isInternational
                  ? `${tripMeta.country} (${tripMeta.stateOrRegion})`
                  : `Domestic India (${tripMeta.stateOrRegion})`}
              </span>
            </span>
          </div>
        </div>

        {/* Banner Details */}
        <div className="absolute bottom-4 left-4 right-4">
          <div className="flex flex-wrap items-center gap-2 text-white/90 text-xs font-semibold mb-1">
            <span>{tripMeta.flag}</span>
            <span>{tripMeta.stateOrRegion}, {tripMeta.country}</span>
            <span>•</span>
            <span>{tripMeta.days} Days</span>
            <span>•</span>
            <span className="text-amber-300 font-bold">₹{(tripMeta.totalBudgetInr / 1000).toFixed(0)}k INR</span>
          </div>
          <h1 className="text-white font-extrabold text-2xl sm:text-3xl leading-tight">
            {tripMeta.title}
          </h1>
          <p className="text-white/80 text-xs mt-1 truncate">
            {tripMeta.route} • {tripMeta.pace}
          </p>
        </div>
      </div>

      {/* Tabs navigation */}
      <div className="bg-white dark:bg-slate-900 border-b border-[#E6EAF2] dark:border-slate-800 sticky top-0 z-10 overflow-auto">
        <div className="flex gap-1 p-2 max-w-5xl mx-auto">
          {tabs.map(t => (
            <button
              key={t.id}
              onClick={() => nav(`/trip/${tripMeta.id}/${t.id}`, { state: navState })}
              className={`px-4 py-2 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#1A1D29] dark:bg-white text-white dark:text-slate-900 shadow-xs'
                  : 'bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-[#4A5568] dark:text-slate-300 hover:bg-[#EEF2F6] dark:hover:bg-slate-700'
              }`}
            >
              {t.label}
              {t.id === 'expenses' && (
                <span className={`ml-1.5 px-1.5 py-0.5 text-[10px] rounded-full font-bold ${
                  activeTab === 'expenses' ? 'bg-white/20 text-white' : 'bg-[#0072FF]/10 text-[#0072FF]'
                }`}>
                  ₹{(totalSpent / 1000).toFixed(1)}k
                </span>
              )}
              {t.id === 'buddies' && buddiesCount > 0 && (
                <span className={`ml-1.5 px-1.5 py-0.5 text-[10px] rounded-full font-bold ${
                  activeTab === 'buddies' ? 'bg-white/20 text-white' : 'bg-[#0072FF]/10 text-[#0072FF]'
                }`}>
                  {buddiesCount}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="p-4 pb-28 space-y-4 max-w-5xl mx-auto">
        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <TripOverviewSummary
            tripId={tripMeta.id}
            title={tripMeta.title}
            destination={tripMeta.destination}
            country={tripMeta.country}
            stateOrRegion={tripMeta.stateOrRegion}
            flag={tripMeta.flag}
            isInternational={tripMeta.isInternational}
            routeSummary={tripMeta.route}
            description={tripMeta.description}
            pace={tripMeta.pace}
            elevation={tripMeta.elevation}
            startDate={tripMeta.startDate}
            endDate={tripMeta.endDate}
            daysCount={tripMeta.days}
            totalDistanceKm={totalDistanceKm}
            totalBudgetInr={totalBudget}
            totalSpentInr={totalSpent}
            localCurrency={tripMeta.localCurrency}
            localCurrencySymbol={tripMeta.localCurrencySymbol}
            localBudget={tripMeta.localBudget}
            tags={tripMeta.tags}
            stops={tripMeta.stops || []}
            days={tripMeta.itineraryWeather.map(d => ({
              day: d.day,
              route: d.route,
              temp: d.temp,
              cond: d.cond,
              wear: d.wear,
            }))}
            expenses={expenses}
            notesText={noteText}
            onNavigateTab={targetTab => nav(`/trip/${tripMeta.id}/${targetTab}`, { state: navState })}
            onExportPDF={() => {
              exportTripToPDF({
                destination: tripMeta.destination,
                title: tripMeta.title,
                duration: `${tripMeta.days} Days (${tripMeta.pace})`,
                totalBudget: `₹${totalBudget.toLocaleString('en-IN')}`,
                totalDistance: `${totalDistanceKm} km`,
                status: 'Completed',
                days: tripMeta.itineraryWeather.map(d => ({
                  day: d.day,
                  title: d.route,
                  cost: `₹${Math.round(totalBudget / Math.max(1, tripMeta.days)).toLocaleString('en-IN')}`,
                  distances: [d.route],
                  main: [`Weather: ${d.temp} (${d.cond})`, `Wear: ${d.wear}`],
                  food: tripMeta.pace,
                })),
              })
              setToastMessage('PDF Itinerary Exported! 📄')
              setTimeout(() => setToastMessage(null), 2500)
            }}
          />
        )}

        {/* WEATHER TAB */}
        {activeTab === 'weather' && (
          <div className="space-y-4">
            <TripWeatherWidget
              destinationId={tripMeta.id}
              destinationName={tripMeta.destination}
              country={tripMeta.country}
              stateOrRegion={tripMeta.stateOrRegion}
              coordinates={tripMeta.coordinates}
              elevation={tripMeta.elevation}
              startDate={tripMeta.startDate}
              endDate={tripMeta.endDate}
              totalDays={tripMeta.days}
              isOngoing={false}
              itineraryDays={tripMeta.itineraryWeather}
            />
          </div>
        )}

        {/* ITINERARY TAB */}
        {activeTab === 'itinerary' && (
          <div className="space-y-3">
            {tripMeta.itineraryWeather.map((item) => (
              <div key={item.day} className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-4 shadow-sm">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="font-bold text-sm text-[#1A1D29]">
                      Day {item.day} — {item.route}
                    </div>
                    <div className="text-[11px] text-[#8B93A5] mt-0.5">
                      Waypoint details • Recommended wear: {item.wear}
                    </div>
                  </div>
                  <div className="px-2.5 py-1 rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] text-right shrink-0 ml-2">
                    <div className="text-xs font-bold text-[#1A1D29]">{item.temp}</div>
                    <div className="text-[10px] text-[#0072FF] font-medium">{item.cond}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* BUDDIES TAB */}
        {activeTab === 'buddies' && (
          <TripBuddiesTab
            trip={{
              ...tripMeta,
              daysCount: tripMeta.days,
              totalBudget: tripMeta.totalBudgetInr,
              totalDistanceKm,
              status: 'Completed',
            }}
            isOngoing={false}
            onToast={(msg) => {
              setToastMessage(msg)
              setTimeout(() => setToastMessage(null), 2800)
            }}
            onCountChange={setBuddiesCount}
          />
        )}

        {/* PACKING TAB */}
        {activeTab === 'packing' && (
          <div className="space-y-4">
            <TripPackingList
              destinationId={tripMeta.id}
              destinationName={tripMeta.destination}
              country={tripMeta.country}
              isInternational={tripMeta.isInternational}
              tripContext={{
                mode: tripMeta.pace,
                startDate: tripMeta.startDate,
                endDate: tripMeta.endDate,
                daysCount: tripMeta.days,
                itinerary: tripMeta.itineraryWeather
              }}
            />
          </div>
        )}

        {/* EXPENSES TAB */}
        {activeTab === 'expenses' && (
          <div className="space-y-4">
            <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-4 sm:p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap justify-between items-start gap-3">
                <div>
                  <div className="text-xs font-semibold text-[#8B93A5]">Budget</div>
                  <div className="text-2xl sm:text-3xl font-extrabold text-[#1A1D29] mt-0.5">
                    ₹{totalBudget.toLocaleString('en-IN')}
                  </div>
                  <div className="text-xs text-[#8B93A5] mt-1 flex items-center gap-2">
                    <span className="font-semibold text-[#1A1D29]">₹{totalSpent.toLocaleString('en-IN')} spent</span>
                    <span>•</span>
                    <span className={remainingBudget < 0 ? 'text-red-500 font-bold' : 'text-emerald-600 font-semibold'}>
                      {remainingBudget >= 0 ? `₹${remainingBudget.toLocaleString('en-IN')} left` : `₹${Math.abs(remainingBudget).toLocaleString('en-IN')} over`}
                    </span>
                  </div>
                </div>

                <button
                  onClick={() => setIsAddExpenseModalOpen(true)}
                  className="px-4 py-2.5 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white text-xs font-bold shadow-md hover:brightness-105 cursor-pointer flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>Enter Expense</span>
                </button>
              </div>

              <div className="h-2 bg-[#F8FAFF] rounded-full border border-[#E6EAF2] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    isOverBudget ? 'bg-red-500' : percentUsed > 85 ? 'bg-amber-500' : 'bg-[#0072FF]'
                  }`}
                  style={{ width: `${percentUsed}%` }}
                />
              </div>
            </div>

            <TripCurrencyConverter
              totalBudgetInr={totalBudget}
              spentInr={totalSpent}
              remainingInr={Math.max(0, remainingBudget)}
              isInternational={tripMeta.isInternational}
              destinationCountry={tripMeta.country}
              destinationState={tripMeta.stateOrRegion}
              localCurrency={tripMeta.localCurrency}
              localCurrencySymbol={tripMeta.localCurrencySymbol}
              localBudget={tripMeta.localBudget}
            />

            <TripExpensesChart
              categoryTotals={categoryTotals}
              totalSpent={totalSpent}
              totalBudget={totalBudget}
              onOpenAddExpense={() => setIsAddExpenseModalOpen(true)}
            />

            <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-4 sm:p-5 shadow-sm space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-sm sm:text-base text-[#1A1D29]">
                  Expenses ({filteredExpenses.length})
                </h3>

                <div className="flex items-center gap-2">
                  <button
                    onClick={handleSyncExpensesWithAI}
                    disabled={aiSyncingExpenses}
                    className="px-3 py-1.5 rounded-full bg-blue-50 text-[#0072FF] border border-blue-200 text-xs font-bold hover:bg-blue-100 transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{aiSyncingExpenses ? 'Syncing...' : 'TravelAI'}</span>
                  </button>

                  <button
                    onClick={() => setIsAddExpenseModalOpen(true)}
                    className="px-3 py-1.5 rounded-full bg-[#1A1D29] text-white text-xs font-semibold hover:bg-black transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
                <button
                  onClick={() => setSelectedFilterCategory('all')}
                  className={`px-3 py-1 rounded-full whitespace-nowrap transition-all cursor-pointer font-medium ${
                    selectedFilterCategory === 'all'
                      ? 'bg-[#1A1D29] text-white'
                      : 'bg-[#F8FAFF] border border-[#E6EAF2] text-[#4A5568]'
                  }`}
                >
                  All ({expenses.length})
                </button>
                {(Object.keys(EXPENSE_CATEGORIES) as ExpenseCategoryKey[]).map((catKey) => {
                  const meta = EXPENSE_CATEGORIES[catKey]
                  const count = expenses.filter(e => e.category === catKey).length
                  const isSelected = selectedFilterCategory === catKey
                  return (
                    <button
                      key={catKey}
                      onClick={() => setSelectedFilterCategory(catKey)}
                      className={`px-3 py-1 rounded-full whitespace-nowrap transition-all cursor-pointer font-medium flex items-center gap-1 ${
                        isSelected
                          ? 'bg-[#1A1D29] text-white'
                          : 'bg-[#F8FAFF] border border-[#E6EAF2] text-[#4A5568]'
                      }`}
                    >
                      <span>{meta.icon}</span>
                      <span>{meta.name}</span>
                      <span className="text-[10px] opacity-70">({count})</span>
                    </button>
                  )
                })}
              </div>

              {filteredExpenses.length === 0 ? (
                <div className="p-6 text-center bg-[#F8FAFF] rounded-2xl border border-dashed border-[#E6EAF2] space-y-2">
                  <div className="font-semibold text-sm text-[#1A1D29]">No expenses yet</div>
                  <button
                    onClick={() => setIsAddExpenseModalOpen(true)}
                    className="px-4 py-2 rounded-full bg-[#1A1D29] text-white text-xs font-semibold cursor-pointer"
                  >
                    + Enter Expense
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredExpenses.map((item) => {
                    const catMeta = EXPENSE_CATEGORIES[item.category] || EXPENSE_CATEGORIES.other
                    return (
                      <div
                        key={item.id}
                        className="p-3 rounded-2xl bg-white border border-[#E6EAF2] flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-9 h-9 rounded-xl flex items-center justify-center text-base shrink-0"
                            style={{ backgroundColor: `${catMeta.color}15`, color: catMeta.color }}
                          >
                            {catMeta.icon}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-[#1A1D29] truncate">
                              {item.title}
                            </div>
                            <div className="text-[11px] text-[#8B93A5]">
                              {item.date} • {item.paymentMethod}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="font-bold text-sm text-[#1A1D29]">
                            ₹{item.amount.toLocaleString('en-IN')}
                          </div>
                          <button
                            onClick={() => handleDeleteExpense(item.id)}
                            aria-label="Delete expense"
                            className="w-8 h-8 rounded-full text-[#94A3B8] hover:text-red-500 hover:bg-red-50 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* MAP TAB */}
        {activeTab === 'map' && (
          <TripMap
            trip={{
              ...tripMeta,
              origin:
                tripMeta.stops?.[0]?.name ||
                tripMeta.route.split('→')[0]?.trim() ||
                'Origin',
              routeSummary: tripMeta.route,
              totalDistanceKm:
                tripMeta.totalDistanceKm ||
                (tripMeta.stops && tripMeta.stops.length > 0
                  ? tripMeta.stops[tripMeta.stops.length - 1].km
                  : 0),
              itinerary: tripMeta.itineraryWeather.map(d => ({
                day: d.day,
                title: d.route,
                route: d.route
              })),
              stops:
                tripMeta.stops && tripMeta.stops.length > 0
                  ? tripMeta.stops
                  : [
                      {
                        name: tripMeta.destination,
                        lat: tripMeta.coordinates.lat,
                        lng: tripMeta.coordinates.lng,
                        day: 1,
                        km: 0,
                        image: tripMeta.coverImage
                      }
                    ]
            }}
          />
        )}

        {/* PHOTOS TAB */}
        {activeTab === 'photos' && (
          <TripPhotosTab
            tripId={tripMeta.id}
            destination={tripMeta.title}
            stopPhotos={
              tripMeta.stops && tripMeta.stops.length > 0
                ? tripMeta.stops.map(s => ({
                    url: s.image || tripMeta.coverImage,
                    label: `${s.name} • Day ${s.day}`
                  }))
                : [{ url: tripMeta.coverImage, label: tripMeta.title }]
            }
          />
        )}

        {/* NEARBY TAB */}
        {activeTab === 'nearby' && (
          <TripNearbyTab
            tripId={tripMeta.id}
            destination={tripMeta.destination}
            country={tripMeta.country}
            route={tripMeta.route}
            existingItineraryPlaces={Array.from(
              new Set([
                ...(tripMeta.stops || []).map(s => s.name),
                ...tripMeta.itineraryWeather.flatMap(d =>
                  d.route.split('→').map(s => s.trim()).filter(Boolean)
                )
              ])
            )}
            onSelectPlaceToVisit={(place, added) => {
              setToastMessage(
                added
                  ? `✓ Added "${place.name}" to places you plan to visit`
                  : `Removed "${place.name}" from visit list`
              )
              setTimeout(() => setToastMessage(null), 2600)
            }}
          />
        )}

        {/* NOTES TAB */}
        {activeTab === 'notes' && (
          <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-4 shadow-sm">
            <textarea
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder={`Add notes for ${tripMeta.title}...`}
              className="w-full h-32 p-3 rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] text-sm focus:outline-none focus:ring-1 focus:ring-[#0072FF]"
            />
            <button
              onClick={handleSaveNotes}
              className="mt-3 w-full py-3 rounded-full bg-[#1A1D29] text-white text-sm font-semibold hover:bg-black transition-colors cursor-pointer"
            >
              {noteSaved ? 'Saved ✓' : 'Save'}
            </button>
          </div>
        )}
      </div>

      {/* Floating Action Button for entering expenses when in Expenses tab */}
      {activeTab === 'expenses' && (
        <button
          onClick={() => setIsAddExpenseModalOpen(true)}
          className="fixed bottom-6 right-6 z-30 px-5 py-3.5 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white font-bold text-sm shadow-xl hover:shadow-2xl hover:brightness-105 active:scale-95 transition-all flex items-center gap-2 cursor-pointer border border-white/20"
        >
          <Plus className="w-5 h-5 stroke-[2.5]" />
          <span>Enter Expense</span>
        </button>
      )}

      {/* Dedicated Add Expense Modal */}
      <AddExpenseModal
        isOpen={isAddExpenseModalOpen}
        onClose={() => setIsAddExpenseModalOpen(false)}
        onAddExpense={handleAddExpense}
        tripDestination={tripMeta.destination}
        days={tripMeta.itineraryWeather.map(d => ({ day: d.day, title: d.route }))}
      />
    </div>
  )
}
