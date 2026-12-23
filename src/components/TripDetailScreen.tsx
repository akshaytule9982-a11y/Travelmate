import { useState, useEffect } from 'react'
import { Plus, Trash2, Sparkles, Check, Clock, Compass } from 'lucide-react'
import TripWeatherWidget, {
  captureDayVisitWeather,
  loadVisitedWeather,
  VisitedDayWeather
} from './TripWeatherWidget'
import TripCurrencyConverter from './TripCurrencyConverter'
import TripExpensesChart from './TripExpensesChart'
import TripPackingList from './TripPackingList'
import TripMap from './TripMap'
import TripPhotosTab from './TripPhotosTab'
import TripNearbyTab from './TripNearbyTab'
import TripBuddiesTab from './TripBuddiesTab'
import AddExpenseModal from './AddExpenseModal'
import { exportTripToPDF } from '../utils/exportTripPDF'
import { getTripMeta, TRIP_REGISTRY } from '../data/tripRegistry'
import TripOverviewSummary, { type VisitorAuthorInfo } from './TripOverviewSummary'
import { DESTINATION_COVERS, resolveTripCoverImage } from '../lib/destinationCovers'
import { getCountryInfo, inferCountryFromTrip } from '../lib/countries'
import { getAccurateTripDistanceKm, parseDistanceNumber } from '../lib/geoDistance'
import { resolveTripBudgetInr } from '../lib/tripBudget'
import { useAuth } from '../hooks/useAuth'
import { isFirebaseAccountEligibleForFirestore } from '../lib/userSync'
import {
  subscribeToSharedTripMembers,
  subscribeToTripBuddies,
  syncSharedTripProgress,
} from '../lib/tripBuddies'
import {
  TripExpenseItem,
  ExpenseCategoryKey,
  EXPENSE_CATEGORIES,
  buildExpensesFromTripPlan,
  generateExpensesWithTravelAI,
  getTripStorageKey,
  loadTripExpenses,
  saveTripExpenses
} from '../types/tripExpense'

type HourlyStep = {
  time: string
  endTime?: string
  title: string
  location?: string
  checkpoint?: string
  guidance: string
  costInr?: number
}

type NormalizedDay = {
  day: number
  title: string
  route: string
  distanceKm: number
  cost: number
  activities: string[]
  hourlySchedule?: HourlyStep[]
  tip: string
}

function parseNum(val: unknown): number {
  if (typeof val === 'number' && !Number.isNaN(val)) return val
  const parsed = parseInt(String(val || '0').replace(/[^0-9]/g, ''), 10)
  return Number.isNaN(parsed) ? 0 : parsed
}

export default function TripDetailScreen({
  trip,
  isOngoing = false,
  isVisitorView = false,
  visitorAuthor,
  onSaveTripCopy,
  tripCopySaved = false,
  onBack,
  onDone,
  onUpdateTrip,
  initialTab
}: {
  trip: any
  isOngoing?: boolean
  isVisitorView?: boolean
  visitorAuthor?: VisitorAuthorInfo
  onSaveTripCopy?: () => void
  tripCopySaved?: boolean
  onBack: () => void
  onDone?: () => void
  onUpdateTrip?: (updated: any) => void
  initialTab?: string
}) {
  const { user, firebaseUser } = useAuth()
  const tripId = String(trip?.id || trip?.destination || trip?.title || 'trip')
  const canonicalSharedTripId = String(trip?.sourceTripId || tripId)
  const destination = String(trip?.destination || trip?.name || trip?.title || 'Trip')

  const rawDays: any[] =
    Array.isArray(trip?.itinerary) && trip.itinerary.length > 0
      ? trip.itinerary
      : Array.isArray(trip?.days)
        ? trip.days
        : []

  const normalizedDays: NormalizedDay[] = rawDays.map((d: any, idx: number) => {
    const hourlySchedule: HourlyStep[] = Array.isArray(d?.hourlySchedule)
      ? d.hourlySchedule
          .map((h: any): HourlyStep | null => {
            const title = String(h?.title || h?.activity || '').trim()
            const time = String(h?.time || '').trim()
            if (!title && !time) return null
            const costInr = parseNum(h?.costInr ?? h?.cost)
            return {
              time: time || '08:00 AM',
              ...(h?.endTime ? { endTime: String(h.endTime).trim() } : {}),
              title: title || 'Scheduled Stop',
              ...(h?.location ? { location: String(h.location).trim() } : {}),
              ...(h?.checkpoint ? { checkpoint: String(h.checkpoint).trim() } : {}),
              guidance:
                String(h?.guidance || h?.tip || '').trim() ||
                'Proceed comfortably and keep water & essentials handy.',
              ...(costInr > 0 ? { costInr } : {}),
            }
          })
          .filter((x: HourlyStep | null): x is HourlyStep => Boolean(x))
      : []

    return {
      day: typeof d.day === 'number' ? d.day : typeof d.dayNumber === 'number' ? d.dayNumber : idx + 1,
      title: String(d.title || `Day ${idx + 1}`).trim(),
      route: String(d.route || d.distances?.[0] || destination).trim(),
      distanceKm:
        typeof d.distanceKm === 'number' && Number.isFinite(d.distanceKm)
          ? Math.round(d.distanceKm)
          : parseDistanceNumber(d.distance || d.distanceKm || d.distances?.[0]),
      cost: typeof d.cost === 'number' ? d.cost : parseNum(d.cost),
      activities: Array.isArray(d.activities)
        ? d.activities.map((a: any) => String(a?.title || a || '').trim()).filter(Boolean)
        : Array.isArray(d.main)
          ? d.main.map((a: any) => String(a || '').trim()).filter(Boolean)
          : d.summary
            ? [String(d.summary).trim()]
            : [],
      ...(hourlySchedule.length > 0 ? { hourlySchedule } : {}),
      tip: String(d.tip || d.food || '').trim()
    }
  })

  const daysCount = trip?.daysCount || trip?.duration_days || normalizedDays.length || 1
  const totalBudget = resolveTripBudgetInr(trip)
  const totalDistanceKm = getAccurateTripDistanceKm(trip)

  const matchRegistryKey = (text: string) =>
    Object.keys(TRIP_REGISTRY).find(k => new RegExp(`\\b${k}\\b`, 'i').test(text))

  const routeStops = (() => {
    const rawStops: any[] =
      Array.isArray(trip?.stops) && trip.stops.length > 0
        ? trip.stops
        : rawDays.flatMap((d: any, idx: number) =>
            Array.isArray(d?.stops)
              ? d.stops.map((s: any) => ({ ...s, day: s?.day ?? d?.day ?? idx + 1 }))
              : []
          )
    const parsed = rawStops
      .map((s: any) => ({
        name: String(s?.name || '').trim(),
        lat: Number(s?.lat),
        lng: Number(s?.lng),
        day: typeof s?.day === 'number' ? s.day : parseNum(s?.day) || 1,
        km: typeof s?.km === 'number' ? s.km : parseNum(s?.km) || 0,
        image: s?.image ? String(s.image).trim() : undefined
      }))
      .filter(s => s.name && Number.isFinite(s.lat) && Number.isFinite(s.lng))

    if (parsed.length > 0) return parsed

    const key = `${trip?.id || ''} ${destination}`.toLowerCase()
    const matched = matchRegistryKey(key)
    if (matched) {
      return getTripMeta(matched).stops || []
    }
    return []
  })()

  const matchedMeta = (() => {
    const key = `${trip?.id || ''} ${destination}`.toLowerCase()
    const matched = matchRegistryKey(key)
    return matched ? getTripMeta(matched) : null
  })()

  const inferredCountry = inferCountryFromTrip(trip)
  const inferredCountryInfo = getCountryInfo(inferredCountry)
  const country = matchedMeta?.country || inferredCountryInfo.name || trip?.country || 'India'
  const flag = matchedMeta?.flag || inferredCountryInfo.flag || trip?.flag || '🇮🇳'
  const stateOrRegion = trip?.stateOrRegion || matchedMeta?.stateOrRegion || destination
  const isInternational =
    typeof matchedMeta?.isInternational === 'boolean'
      ? matchedMeta.isInternational
      : country.toLowerCase() !== 'india'
  const localCurrency = trip?.localCurrency || matchedMeta?.localCurrency || 'INR'
  const localCurrencySymbol =
    trip?.localCurrencySymbol || matchedMeta?.localCurrencySymbol || '₹'
  const summaryText =
    trip?.description ||
    `${trip?.origin || routeStops[0]?.name ? `${trip?.origin || routeStops[0]?.name} → ` : ''}${destination}${
      totalDistanceKm > 0 ? ` • ${totalDistanceKm.toLocaleString('en-IN')} km` : ''
    }`

  const buildInitialExpenses = () => {
    if (isVisitorView) {
      if (Array.isArray(trip?.expenses) && trip.expenses.length > 0) {
        return trip.expenses
      }
      return buildExpensesFromTripPlan(trip, matchedMeta?.defaultExpenses)
    }
    if (isOngoing) {
      const savedOnTrip = Array.isArray(trip?.expenses)
        ? trip.expenses.filter((e: any) => !String(e?.id || '').startsWith('ai-exp-'))
        : []
      const loaded = loadTripExpenses(tripId, savedOnTrip)
      return loaded.filter(e => !String(e.id || '').startsWith('ai-exp-'))
    }
    const derived = buildExpensesFromTripPlan(trip, matchedMeta?.defaultExpenses)
    const loaded = loadTripExpenses(tripId, derived)
    const isKedar = destination.toLowerCase().includes('kedar') || tripId.toLowerCase().includes('kedar')
    const hasPollutedKedarnath =
      !isKedar &&
      loaded.some(
        e =>
          e.id === 'exp-4' ||
          e.id === 'exp-7' ||
          e.title.toLowerCase().includes('kedarnath')
      )
    return hasPollutedKedarnath ? derived : loaded
  }

  const [activeTab, setActiveTab] = useState<string>(initialTab || 'overview')
  const [buddiesCount, setBuddiesCount] = useState<number>(0)

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab)
  }, [initialTab])

  useEffect(() => {
    if (isVisitorView || !isFirebaseAccountEligibleForFirestore(firebaseUser) || !user?.uid) {
      setBuddiesCount(0)
      return
    }
    const activeSet = new Set<string>()
    let memberUids = new Set<string>()
    let inviteUids = new Set<string>()
    const recompute = () => {
      activeSet.clear()
      memberUids.forEach((u) => { if (u !== user.uid) activeSet.add(u) })
      inviteUids.forEach((u) => { if (u !== user.uid) activeSet.add(u) })
      setBuddiesCount(activeSet.size)
    }
    const unsubInv = subscribeToTripBuddies(canonicalSharedTripId, user.uid, (list) => {
      inviteUids = new Set(
        list
          .filter((i) => i.status === 'accepted' || i.status === 'pending')
          .map((i) => (i.recipientUid === user.uid ? i.senderUid : i.recipientUid))
      )
      recompute()
    })
    const unsubMem = subscribeToSharedTripMembers(canonicalSharedTripId, user.uid, (list) => {
      memberUids = new Set(
        list.filter((m) => m.status === 'joined' || m.status === 'pending').map((m) => m.uid)
      )
      recompute()
    })
    return () => {
      unsubInv()
      unsubMem()
    }
  }, [canonicalSharedTripId, firebaseUser, user?.uid, isVisitorView])
  const [completedDays, setCompletedDays] = useState<number[]>(() =>
    Array.isArray(trip?.completedDays) ? trip.completedDays : []
  )
  const [completedHours, setCompletedHours] = useState<string[]>(() =>
    Array.isArray(trip?.completedHours) ? trip.completedHours : []
  )
  const [visitedWeather, setVisitedWeather] = useState<Record<number, VisitedDayWeather>>(() =>
    loadVisitedWeather(tripId, trip?.visitedWeather)
  )
  const [expenses, setExpenses] = useState<TripExpenseItem[]>(buildInitialExpenses)
  const [aiSyncingExpenses, setAiSyncingExpenses] = useState(false)
  const [isAddExpenseModalOpen, setIsAddExpenseModalOpen] = useState(false)
  const [selectedFilterCategory, setSelectedFilterCategory] = useState<'all' | ExpenseCategoryKey>('all')
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [noteText, setNoteText] = useState<string>(() => {
    try {
      return localStorage.getItem(`travelmate_trip_notes_${tripId}`) || ''
    } catch {
      return ''
    }
  })
  const [noteSaved, setNoteSaved] = useState(false)

  useEffect(() => {
    setExpenses(buildInitialExpenses())
    setCompletedDays(Array.isArray(trip?.completedDays) ? trip.completedDays : [])
    setCompletedHours(Array.isArray(trip?.completedHours) ? trip.completedHours : [])
    setVisitedWeather(loadVisitedWeather(tripId, trip?.visitedWeather))
    try {
      setNoteText(localStorage.getItem(`travelmate_trip_notes_${tripId}`) || '')
    } catch {
      setNoteText('')
    }
  }, [tripId])

  const handleSyncExpensesWithAI = async () => {
    if (aiSyncingExpenses) return
    setAiSyncingExpenses(true)
    try {
      const aiItems = await generateExpensesWithTravelAI({
        ...trip,
        country,
        stateOrRegion,
        isInternational,
        localCurrency,
        localCurrencySymbol
      })
      if (aiItems.length > 0) {
        setExpenses(aiItems)
        saveTripExpenses(tripId, aiItems)
        onUpdateTrip?.({ ...trip, expenses: aiItems })
        showToast(`✨ Synced ${aiItems.length} TravelAI expenses for ${destination}`)
      }
    } catch {
      const derived = buildExpensesFromTripPlan(trip, matchedMeta?.defaultExpenses)
      if (derived.length > 0) {
        setExpenses(derived)
        saveTripExpenses(tripId, derived)
      }
      showToast('Updated expenses from planned trip itinerary')
    } finally {
      setAiSyncingExpenses(false)
    }
  }

  // Auto-enrich expenses with TravelAI once if user opens a planned trip with no saved expenses yet
  useEffect(() => {
    if (isVisitorView) return
    let cancelled = false
    const hasSaved = (() => {
      try {
        const raw = localStorage.getItem(getTripStorageKey(tripId))
        return Boolean(raw && raw !== '[]')
      } catch {
        return false
      }
    })()
    if (!isOngoing && !hasSaved && !matchedMeta && normalizedDays.length > 0) {
      generateExpensesWithTravelAI({
        ...trip,
        country,
        stateOrRegion,
        isInternational,
        localCurrency,
        localCurrencySymbol
      })
        .then(aiItems => {
          if (!cancelled && aiItems.length > 0) {
            setExpenses(aiItems)
            saveTripExpenses(tripId, aiItems)
          }
        })
        .catch(() => {})
    }
    return () => {
      cancelled = true
    }
  }, [tripId, isVisitorView])

  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(null), 2800)
  }

  const allHourlyItems = normalizedDays.flatMap(d =>
    (d.hourlySchedule || []).map((step, hourIdx) => ({
      day: d.day,
      hourIdx,
      key: `d${d.day}_h${hourIdx}`,
      step
    }))
  )
  const hasHourlyPlan = allHourlyItems.length > 0
  const doneHoursCount = allHourlyItems.filter(item => completedHours.includes(item.key)).length
  const nextHourlyItem = allHourlyItems.find(item => !completedHours.includes(item.key)) || null

  const toggleHourDone = (dayNum: number, hourIdx: number) => {
    const key = `d${dayNum}_h${hourIdx}`
    const isNowDone = !completedHours.includes(key)
    const nextHours = isNowDone
      ? [...completedHours, key]
      : completedHours.filter(k => k !== key)

    const dayObj = normalizedDays.find(d => d.day === dayNum)
    const dayHourCount = dayObj?.hourlySchedule?.length || 0
    const allDayHoursDone =
      dayHourCount > 0 &&
      Array.from({ length: dayHourCount }).every((_, idx) => nextHours.includes(`d${dayNum}_h${idx}`))

    let nextDays = completedDays
    if (allDayHoursDone && !completedDays.includes(dayNum)) {
      nextDays = [...completedDays, dayNum].sort((a, b) => a - b)
    } else if (!allDayHoursDone && completedDays.includes(dayNum)) {
      nextDays = completedDays.filter(d => d !== dayNum)
    }

    setCompletedHours(nextHours)
    setCompletedDays(nextDays)
    const nextTripState = { ...trip, completedHours: nextHours, completedDays: nextDays, visitedWeather }
    onUpdateTrip?.(nextTripState)
    void syncSharedTripProgress(nextTripState)

    if (isNowDone) {
      const doneStep = dayObj?.hourlySchedule?.[hourIdx]
      const upcoming = allHourlyItems.find(item => !nextHours.includes(item.key))
      if (upcoming) {
        showToast(`✓ ${doneStep?.title || 'Step done'} · Next: ${upcoming.step.time} ${upcoming.step.title}`)
      } else {
        showToast('🎉 All hourly checkpoints completed! Ready to finish your journey.')
      }
    }
  }

  const toggleDayDone = (dayNum: number) => {
    const isNowVisited = !completedDays.includes(dayNum)
    const next = isNowVisited
      ? [...completedDays, dayNum].sort((a, b) => a - b)
      : completedDays.filter(d => d !== dayNum)
    setCompletedDays(next)
    const nextTripState = { ...trip, completedDays: next, completedHours, visitedWeather }
    onUpdateTrip?.(nextTripState)
    void syncSharedTripProgress(nextTripState)

    if (isNowVisited && isOngoing) {
      const dayObj = normalizedDays.find(d => d.day === dayNum)
      const rawPlace = dayObj?.route || dayObj?.title || destination
      const parts = rawPlace.split('→').map(s => s.trim()).filter(Boolean)
      const placeName = parts.length > 0 ? parts[parts.length - 1] : destination
      const matchingStop = routeStops.find(s => s.day === dayNum)
      const coords = matchingStop
        ? { lat: matchingStop.lat, lng: matchingStop.lng }
        : matchedMeta?.coordinates

      captureDayVisitWeather({
        tripId,
        dayNumber: dayNum,
        placeName,
        country,
        coordinates: coords
      })
        .then(snapshot => {
          const nextMap = { ...loadVisitedWeather(tripId, visitedWeather), [dayNum]: snapshot }
          setVisitedWeather(nextMap)
          onUpdateTrip?.({ ...trip, completedDays: next, completedHours, visitedWeather: nextMap })
          showToast(`Saved ${placeName} weather (${snapshot.visitDateFormatted})`)
        })
        .catch(() => {})
    }
  }

  // Expense calculations
  const totalSpent = expenses.reduce((sum, item) => sum + item.amount, 0)
  const remainingBudget = totalBudget - totalSpent
  const percentUsed = totalBudget > 0 ? Math.min(100, Math.round((totalSpent / totalBudget) * 100)) : 0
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
    saveTripExpenses(tripId, updated)
    onUpdateTrip?.({ ...trip, expenses: updated })
    showToast(`✓ Added ₹${newExpense.amount.toLocaleString('en-IN')} for "${newExpense.title}"`)
  }

  const handleDeleteExpense = (expenseId: string) => {
    const target = expenses.find(e => e.id === expenseId)
    const updated = expenses.filter(e => e.id !== expenseId)
    setExpenses(updated)
    saveTripExpenses(tripId, updated)
    onUpdateTrip?.({ ...trip, expenses: updated })
    if (target) {
      showToast(`Removed ₹${target.amount.toLocaleString('en-IN')}`)
    }
  }

  const handleExportPDF = () => {
    const dayLabel = daysCount === 1 ? '1 Day' : `${daysCount} Days`
    exportTripToPDF({
      destination,
      title: trip?.title || `${destination} • ${dayLabel} Itinerary`,
      duration: `${dayLabel} (${trip?.mode || 'Trip'})`,
      totalBudget: `₹${totalBudget.toLocaleString('en-IN')}`,
      totalDistance: `${totalDistanceKm} km`,
      status: isOngoing ? 'Ongoing' : 'Completed',
      days: normalizedDays.map(d => ({
        day: d.day,
        title: d.title,
        cost: `₹${d.cost.toLocaleString('en-IN')}`,
        distances: [`${d.route} (${d.distanceKm} km)`],
        main:
          d.hourlySchedule && d.hourlySchedule.length > 0
            ? d.hourlySchedule.map(
                h =>
                  `${h.time}${h.endTime ? `–${h.endTime}` : ''} · ${h.title}${
                    h.guidance ? ` — ${h.guidance}` : ''
                  }`
              )
            : d.activities,
        completed: completedDays.includes(d.day),
        completedActivities:
          d.hourlySchedule && d.hourlySchedule.length > 0
            ? d.hourlySchedule
                .map((_, idx) => (completedHours.includes(`d${d.day}_h${idx}`) ? idx : -1))
                .filter(idx => idx >= 0)
            : undefined,
        food: d.tip
      }))
    })
    showToast('PDF Itinerary Exported! 📄')
  }

  const filteredExpenses =
    selectedFilterCategory === 'all'
      ? expenses
      : expenses.filter(e => e.category === selectedFilterCategory)

  const allTabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'itinerary', label: 'Itinerary' },
    { id: 'buddies', label: 'Buddies' },
    { id: 'map', label: 'Map' },
    { id: 'weather', label: 'Weather' },
    { id: 'packing', label: 'Packing' },
    { id: 'expenses', label: isVisitorView ? 'Budget' : 'Expenses' },
    { id: 'photos', label: 'Photos' },
    { id: 'nearby', label: 'Nearby' },
    { id: 'notes', label: 'Notes' }
  ]
  const tabs = isVisitorView
    ? allTabs.filter(t => !['buddies', 'packing', 'notes'].includes(t.id))
    : allTabs

  const handleSaveNotes = () => {
    try {
      localStorage.setItem(`travelmate_trip_notes_${tripId}`, noteText)
    } catch {}
    onUpdateTrip?.({ ...trip, notes: noteText })
    setNoteSaved(true)
    setTimeout(() => setNoteSaved(false), 2000)
  }

  const weatherDays = normalizedDays.map(d => ({
    day: d.day,
    route: d.route,
    temp: '24° / 15°C',
    cond: '⛅ Partly Cloudy',
    wear: 'Comfortable layers'
  }))

  // Extract unique places for Nearby highlights
  const nearbyPlaces = Array.from(
    new Set(
      normalizedDays.flatMap(d => [
        ...d.route.split('→').map(s => s.trim()).filter(Boolean),
        ...d.activities.slice(0, 2)
      ])
    )
  ).slice(0, 8)

  return (
    <div className="fixed inset-0 z-[200] bg-[#F8FAFF] dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-y-auto font-sans transition-colors duration-200">
      {toastMessage && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[250] bg-[#1A1D29] text-white px-4 py-2.5 rounded-full text-xs font-semibold shadow-xl border border-[#232B42]">
          {toastMessage}
        </div>
      )}

      {/* Banner */}
      <div className="h-72 bg-slate-900 relative overflow-hidden">
        <img
          src={resolveTripCoverImage({ ...trip, destination, id: tripId })}
          alt={destination}
          referrerPolicy="no-referrer"
          onError={e => {
            ;(e.currentTarget as HTMLImageElement).src = DESTINATION_COVERS.defaultMountain
          }}
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent" />

        <div className="absolute top-4 left-4 right-4 flex items-center justify-between z-10">
          <button
            onClick={onBack}
            aria-label="Go back"
            className="w-10 h-10 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-black/70 transition-colors cursor-pointer backdrop-blur-xs"
          >
            ←
          </button>

          <div className="flex items-center gap-2">
            {isVisitorView && visitorAuthor ? (
              <div className="px-3 py-1 rounded-full bg-black/60 text-white text-xs font-semibold shadow-md backdrop-blur-xs flex items-center gap-2 border border-white/15">
                {visitorAuthor.avatar && (
                  <img
                    src={visitorAuthor.avatar}
                    alt={visitorAuthor.name}
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 rounded-full object-cover"
                  />
                )}
                <span className="truncate max-w-[180px]">
                  {visitorAuthor.name.split(' ')[0]}&apos;s Trip
                </span>
              </div>
            ) : isOngoing ? (
              <span className="px-3 py-1 rounded-full bg-orange-500/90 text-white text-xs font-bold shadow-md backdrop-blur-xs border border-orange-300/30 tabular-nums">
                {daysCount === 1 && hasHourlyPlan
                  ? `🧳 Ongoing (${doneHoursCount}/${allHourlyItems.length} steps)`
                  : `🧳 Ongoing (${completedDays.length}/${daysCount} days)`}
              </span>
            ) : (
              <span className="px-3 py-1 rounded-full bg-blue-600/90 text-white text-xs font-bold shadow-md backdrop-blur-xs flex items-center gap-1.5 border border-blue-400/30">
                <span>{flag}</span>
                <span>{isInternational ? `${country}` : `Domestic India (${stateOrRegion})`}</span>
              </span>
            )}
          </div>
        </div>

        <div className="absolute bottom-4 left-4 right-4">
          <div className="flex flex-wrap items-center gap-2 text-white/90 text-xs font-semibold mb-1 tabular-nums">
            <span>{flag}</span>
            <span>{stateOrRegion}, {country}</span>
            <span>•</span>
            <span>{daysCount === 1 ? '1 Day' : `${daysCount} Days`}</span>
            <span>•</span>
            <span className="text-amber-300 font-bold">
              ₹{Math.round(totalBudget / 1000)}k INR
            </span>
          </div>
          <h1 className="text-white font-extrabold text-2xl sm:text-3xl leading-tight truncate">
            {trip?.title || destination}
          </h1>
          <p className="text-white/80 text-xs mt-1 truncate">
            {trip?.routeSummary ||
              trip?.route ||
              (trip?.origin ? `${trip.origin} → ${destination}` : destination)}{' '}
            {isVisitorView && visitorAuthor
              ? `• Shared by ${visitorAuthor.name}`
              : `• ${trip?.mode || 'TravelMate'}`}
          </p>
        </div>
      </div>

      {/* Pill Tabs Navigation */}
      <div className="bg-white dark:bg-slate-900 border-b border-[#E6EAF2] dark:border-slate-800 sticky top-0 z-20 overflow-auto">
        <div className="flex gap-1 p-2 max-w-5xl mx-auto">
          {tabs.map(t => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`px-4 py-2 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#1A1D29] dark:bg-white text-white dark:text-slate-900 shadow-xs'
                  : 'bg-[#F8FAFF] dark:bg-slate-800 border border-[#E6EAF2] dark:border-slate-700 text-[#4A5568] dark:text-slate-300 hover:bg-[#EEF2F6] dark:hover:bg-slate-700'
              }`}
            >
              {t.label}
              {t.id === 'expenses' && (
                <span
                  className={`ml-1.5 px-1.5 py-0.5 text-[10px] rounded-full font-bold ${
                    activeTab === 'expenses'
                      ? 'bg-white/20 text-white'
                      : 'bg-[#0072FF]/10 text-[#0072FF]'
                  }`}
                >
                  ₹{(totalSpent / 1000).toFixed(1)}k
                </span>
              )}
              {t.id === 'buddies' && buddiesCount > 0 && (
                <span
                  className={`ml-1.5 px-1.5 py-0.5 text-[10px] rounded-full font-bold ${
                    activeTab === 'buddies'
                      ? 'bg-white/20 text-white'
                      : 'bg-[#0072FF]/10 text-[#0072FF]'
                  }`}
                >
                  {buddiesCount}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Content */}
      <div className="p-4 pb-28 space-y-4 max-w-5xl mx-auto">
        {activeTab === 'overview' && (
          <TripOverviewSummary
            tripId={tripId}
            title={trip?.title || destination}
            destination={destination}
            country={country}
            stateOrRegion={stateOrRegion}
            flag={flag}
            isInternational={isInternational}
            routeSummary={
              trip?.routeSummary ||
              trip?.route ||
              (trip?.origin ? `${trip.origin} → ${destination}` : destination)
            }
            description={summaryText}
            pace={trip?.mode || matchedMeta?.pace}
            elevation={matchedMeta?.elevation}
            startDate={trip?.startDate || trip?.start_date}
            endDate={trip?.endDate || trip?.end_date}
            daysCount={daysCount}
            totalDistanceKm={totalDistanceKm}
            totalBudgetInr={totalBudget}
            totalSpentInr={totalSpent}
            localCurrency={localCurrency}
            localCurrencySymbol={localCurrencySymbol}
            localBudget={matchedMeta?.localBudget}
            tags={Array.isArray(trip?.tags) ? trip.tags : matchedMeta?.tags}
            stops={routeStops}
            days={normalizedDays.map(d => ({
              day: d.day,
              title: d.title,
              route: d.route,
              distanceKm: d.distanceKm,
              cost: d.cost,
              activities: d.activities,
              ...(d.hourlySchedule ? { hourlySchedule: d.hourlySchedule } : {}),
              tip: d.tip,
            }))}
            expenses={expenses}
            isOngoing={isOngoing && !isVisitorView}
            completedDays={completedDays}
            completedHours={completedHours}
            onToggleHourDone={toggleHourDone}
            notesText={noteText}
            isVisitorView={isVisitorView}
            visitorAuthor={visitorAuthor}
            onSaveTripCopy={onSaveTripCopy}
            tripCopySaved={tripCopySaved}
            onNavigateTab={targetTab => setActiveTab(targetTab)}
            onExportPDF={handleExportPDF}
            onMarkTripDone={onDone}
            canMarkTripDone={Boolean(isOngoing && !isVisitorView && onDone)}
          />
        )}

        {activeTab === 'itinerary' && (
          <div className="space-y-4">
            {/* Interactive Live Guidance Card for Ongoing Hourly Trips */}
            {isOngoing && !isVisitorView && hasHourlyPlan && (
              <div className="rounded-[20px] bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-900/60 p-4 sm:p-5 space-y-3 shadow-xs">
                <div className="flex items-center justify-between gap-2 text-xs font-bold tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-[#0072FF] dark:text-sky-400">
                    <Compass className="w-4 h-4 shrink-0" />
                    <span>{nextHourlyItem ? 'Current Step · Live Guide' : '1-Day Journey Complete'}</span>
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {doneHoursCount} / {allHourlyItems.length} steps
                  </span>
                </div>

                {nextHourlyItem ? (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                      {nextHourlyItem.step.time}
                      {nextHourlyItem.step.endTime ? `–${nextHourlyItem.step.endTime}` : ''}
                      {(nextHourlyItem.step.checkpoint || nextHourlyItem.step.location)
                        ? ` · ${[nextHourlyItem.step.checkpoint, nextHourlyItem.step.location].filter(Boolean).join(' · ')}`
                        : ''}
                    </div>
                    <div className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                      {nextHourlyItem.step.title}
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {nextHourlyItem.step.guidance}
                    </p>
                    <button
                      type="button"
                      onClick={() => toggleHourDone(nextHourlyItem.day, nextHourlyItem.hourIdx)}
                      className="min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-black dark:bg-sky-500 dark:hover:bg-sky-600 text-white text-xs font-semibold cursor-pointer transition-colors inline-flex items-center gap-2 mt-1"
                    >
                      <Check className="w-4 h-4 shrink-0" />
                      <span>Complete This Step</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                      Every hour of your trip is checked off! Tap below to move this journey to Completed Trips.
                    </div>
                  </div>
                )}
              </div>
            )}

            {normalizedDays.length === 0 ? (
              trip?.rawText ? (
                <div className="rounded-[1.5rem] bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-5 text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed shadow-sm">
                  {String(trip.rawText)}
                </div>
              ) : (
                <div className="rounded-[1.5rem] bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 p-6 text-center text-sm text-gray-500 dark:text-slate-400">
                  No itinerary days recorded for this trip yet.
                </div>
              )
            ) : (
              normalizedDays.map((d: NormalizedDay) => {
                const dayHourly = d.hourlySchedule || []
                const showHourly = dayHourly.length > 0
                return (
                  <div key={d.day} className="bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 rounded-[20px] p-4 sm:p-5 space-y-3">
                    <div className="flex justify-between items-center gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {showHourly && <Clock className="w-4 h-4 text-[#0072FF] shrink-0" />}
                          <b className="text-slate-900 dark:text-white text-sm sm:text-base">
                            {showHourly && daysCount === 1
                              ? `Hour-by-Hour: ${d.title}`
                              : `Day ${d.day}: ${d.title}`}
                          </b>
                        </div>
                        <div className="text-xs sm:text-sm text-gray-500 dark:text-slate-400 mt-1 tabular-nums">
                          {d.route} • {d.distanceKm} km • ₹{d.cost.toLocaleString('en-IN')}
                        </div>
                      </div>
                      {isOngoing && !isVisitorView && (
                        <input
                          type="checkbox"
                          checked={completedDays.includes(d.day)}
                          onChange={() => toggleDayDone(d.day)}
                          aria-label={`Mark Day ${d.day} complete`}
                          className="w-5 h-5 cursor-pointer accent-green-600 shrink-0"
                        />
                      )}
                    </div>

                    {showHourly ? (
                      <div className="pt-2 space-y-3">
                        {dayHourly.map((slot, hIdx) => {
                          const hourKey = `d${d.day}_h${hIdx}`
                          const isHourDone = completedHours.includes(hourKey)
                          const isNext = nextHourlyItem?.key === hourKey && isOngoing && !isVisitorView
                          return (
                            <div
                              key={`${slot.time}-${hIdx}`}
                              className={`flex gap-3 rounded-2xl p-3 border transition-colors ${
                                isNext
                                  ? 'bg-sky-50/70 dark:bg-sky-950/25 border-sky-200 dark:border-sky-800'
                                  : isHourDone
                                    ? 'bg-slate-50/60 dark:bg-slate-800/30 border-slate-100 dark:border-slate-800/70'
                                    : 'bg-slate-50/40 dark:bg-slate-800/40 border-slate-100 dark:border-slate-800'
                              }`}
                            >
                              {isOngoing && !isVisitorView && (
                                <button
                                  type="button"
                                  onClick={() => toggleHourDone(d.day, hIdx)}
                                  aria-label={isHourDone ? `Uncheck ${slot.title}` : `Check off ${slot.title}`}
                                  className="min-w-[44px] min-h-[44px] -m-1.5 flex items-center justify-center shrink-0 cursor-pointer"
                                >
                                  <div
                                    className={`w-6 h-6 rounded-full border flex items-center justify-center transition-colors ${
                                      isHourDone
                                        ? 'bg-emerald-500 border-emerald-500 text-white'
                                        : isNext
                                          ? 'border-[#0072FF] bg-white dark:bg-slate-900'
                                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                                    }`}
                                  >
                                    {isHourDone && <Check className="w-3.5 h-3.5" />}
                                  </div>
                                </button>
                              )}

                              <div className="flex-1 min-w-0">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-semibold tabular-nums">
                                      <span className={isNext ? 'text-[#0072FF] dark:text-sky-400' : 'text-slate-700 dark:text-slate-300'}>
                                        {slot.time}
                                        {slot.endTime ? `–${slot.endTime}` : ''}
                                      </span>
                                      {(slot.checkpoint || slot.location) && (
                                        <span className="text-slate-500 dark:text-slate-400">
                                          · {[slot.checkpoint, slot.location].filter(Boolean).join(' · ')}
                                        </span>
                                      )}
                                    </div>
                                    <div
                                      className={`text-sm font-bold mt-0.5 leading-snug ${
                                        isHourDone
                                          ? 'line-through text-slate-400 dark:text-slate-500'
                                          : 'text-slate-900 dark:text-white'
                                      }`}
                                    >
                                      {slot.title}
                                    </div>
                                  </div>
                                  {typeof slot.costInr === 'number' && slot.costInr > 0 && (
                                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
                                      ₹{slot.costInr.toLocaleString('en-IN')}
                                    </span>
                                  )}
                                </div>

                                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                                  {slot.guidance}
                                </p>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {d.activities.map((a: string, i: number) => (
                          <div key={i} className="text-sm text-slate-700 dark:text-slate-300">
                            • {a}
                          </div>
                        ))}
                      </div>
                    )}

                    {d.tip && (
                      <div className="mt-2 bg-[#F8FAFF] dark:bg-slate-800 rounded-xl px-3 py-2 text-xs text-[#4A5568] dark:text-slate-300">
                        💡 {d.tip}
                      </div>
                    )}
                  </div>
                )
              })
            )}

            {isOngoing && !isVisitorView && onDone && (
              <div className="mt-6 mb-6 space-y-2.5 text-center">
                {hasHourlyPlan ? (
                  doneHoursCount < allHourlyItems.length && (
                    <div className="text-xs text-gray-500 dark:text-slate-400 tabular-nums">
                      {doneHoursCount}/{allHourlyItems.length} hourly steps checked — or finish early below
                    </div>
                  )
                ) : (
                  completedDays.length < daysCount && (
                    <div className="text-xs text-gray-500 dark:text-slate-400 tabular-nums">
                      {completedDays.length}/{daysCount} days checked — or finish early below
                    </div>
                  )
                )}
                <button
                  type="button"
                  onClick={onDone}
                  className="w-full min-h-[48px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-full py-4 font-bold cursor-pointer transition-colors shadow-md"
                >
                  {(hasHourlyPlan ? doneHoursCount === allHourlyItems.length : completedDays.length === daysCount)
                    ? '✓ Done - Move to Journeys Completed'
                    : '✓ Complete Journey & Move to Completed Trips'}
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'buddies' && (
          <TripBuddiesTab
            trip={{
              ...trip,
              id: tripId,
              destination,
              country,
              routeSummary:
                trip?.routeSummary ||
                trip?.route ||
                (trip?.origin ? `${trip.origin} → ${destination}` : destination),
              daysCount,
              totalDistanceKm,
              totalBudget,
              flag,
              mode: trip?.mode || matchedMeta?.pace,
            }}
            isOngoing={isOngoing}
            onToast={showToast}
            onCountChange={setBuddiesCount}
          />
        )}

        {activeTab === 'weather' && (
          <TripWeatherWidget
            destinationId={tripId}
            destinationName={destination}
            country={country}
            stateOrRegion={stateOrRegion}
            coordinates={matchedMeta?.coordinates}
            startDate={trip?.startDate}
            endDate={trip?.endDate}
            totalDays={daysCount}
            isOngoing={isOngoing}
            completedDays={completedDays}
            visitedWeather={visitedWeather}
            onMarkDayVisited={dayNum => {
              if (!completedDays.includes(dayNum)) {
                toggleDayDone(dayNum)
              }
            }}
            onVisitedWeatherChange={records => {
              setVisitedWeather(records)
              onUpdateTrip?.({ ...trip, visitedWeather: records })
            }}
            itineraryDays={weatherDays}
          />
        )}

        {activeTab === 'packing' && (
          <TripPackingList
            destinationId={tripId}
            destinationName={destination}
            country={country}
            isInternational={isInternational}
            tripContext={{
              mode: trip?.mode,
              startDate: trip?.startDate,
              endDate: trip?.endDate,
              daysCount,
              itinerary: normalizedDays,
              packingList: trip?.packingList
            }}
          />
        )}

        {activeTab === 'expenses' && (
          <div className="space-y-4">
            <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-4 sm:p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap justify-between items-start gap-3">
                <div>
                  <div className="text-xs font-semibold text-[#8B93A5]">
                    {isVisitorView && visitorAuthor ? `${visitorAuthor.name.split(' ')[0]}'s Trip Budget` : 'Budget'}
                  </div>
                  <div className="text-2xl sm:text-3xl font-extrabold text-[#1A1D29] mt-0.5">
                    ₹{totalBudget.toLocaleString('en-IN')}
                  </div>
                  <div className="text-xs text-[#8B93A5] mt-1 flex items-center gap-2">
                    <span className="font-semibold text-[#1A1D29]">
                      ₹{totalSpent.toLocaleString('en-IN')} spent
                    </span>
                    {!isVisitorView && (
                      <>
                        <span>•</span>
                        <span
                          className={
                            remainingBudget < 0
                              ? 'text-red-500 font-bold'
                              : 'text-emerald-600 font-semibold'
                          }
                        >
                          {remainingBudget >= 0
                            ? `₹${remainingBudget.toLocaleString('en-IN')} left`
                            : `₹${Math.abs(remainingBudget).toLocaleString('en-IN')} over`}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {!isVisitorView && (
                  <button
                    onClick={() => setIsAddExpenseModalOpen(true)}
                    className="px-4 py-2.5 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white text-xs font-bold shadow-md hover:brightness-105 cursor-pointer flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                    <span>Enter Expense</span>
                  </button>
                )}
              </div>

              <div className="h-2 bg-[#F8FAFF] rounded-full border border-[#E6EAF2] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    isOverBudget
                      ? 'bg-red-500'
                      : percentUsed > 85
                        ? 'bg-amber-500'
                        : 'bg-[#0072FF]'
                  }`}
                  style={{ width: `${percentUsed}%` }}
                />
              </div>
            </div>

            <TripCurrencyConverter
              totalBudgetInr={totalBudget}
              spentInr={totalSpent}
              remainingInr={Math.max(0, remainingBudget)}
              isInternational={isInternational}
              destinationCountry={country}
              destinationState={stateOrRegion}
              localCurrency={localCurrency}
              localCurrencySymbol={localCurrencySymbol}
            />

            <TripExpensesChart
              categoryTotals={categoryTotals}
              totalSpent={totalSpent}
              totalBudget={totalBudget}
              onOpenAddExpense={isVisitorView ? undefined : () => setIsAddExpenseModalOpen(true)}
            />

            <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-4 sm:p-5 shadow-sm space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-sm sm:text-base text-[#1A1D29]">
                  {isVisitorView ? `Recorded Costs (${filteredExpenses.length})` : `Expenses (${filteredExpenses.length})`}
                </h3>
                {!isVisitorView && (
                  <div className="flex items-center gap-2">
                    {!isOngoing && (
                      <button
                        onClick={handleSyncExpensesWithAI}
                        disabled={aiSyncingExpenses}
                        className="px-3 py-1.5 rounded-full bg-blue-50 text-[#0072FF] border border-blue-200 text-xs font-bold hover:bg-blue-100 cursor-pointer flex items-center gap-1 disabled:opacity-60"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{aiSyncingExpenses ? 'Syncing...' : 'TravelAI'}</span>
                      </button>
                    )}
                    <button
                      onClick={() => setIsAddExpenseModalOpen(true)}
                      className="px-3 py-1.5 rounded-full bg-[#1A1D29] text-white text-xs font-semibold hover:bg-black cursor-pointer flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
                <button
                  onClick={() => setSelectedFilterCategory('all')}
                  className={`px-3 py-1 rounded-full whitespace-nowrap cursor-pointer font-medium ${
                    selectedFilterCategory === 'all'
                      ? 'bg-[#1A1D29] text-white'
                      : 'bg-[#F8FAFF] border border-[#E6EAF2] text-[#4A5568]'
                  }`}
                >
                  All ({expenses.length})
                </button>
                {(Object.keys(EXPENSE_CATEGORIES) as ExpenseCategoryKey[]).map(catKey => {
                  const meta = EXPENSE_CATEGORIES[catKey]
                  const count = expenses.filter(e => e.category === catKey).length
                  return (
                    <button
                      key={catKey}
                      onClick={() => setSelectedFilterCategory(catKey)}
                      className={`px-3 py-1 rounded-full whitespace-nowrap cursor-pointer font-medium flex items-center gap-1 ${
                        selectedFilterCategory === catKey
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
                  <div className="font-semibold text-sm text-[#1A1D29]">No expenses recorded</div>
                  {!isVisitorView && (
                    <button
                      onClick={() => setIsAddExpenseModalOpen(true)}
                      className="px-4 py-2 rounded-full bg-[#1A1D29] text-white text-xs font-semibold cursor-pointer"
                    >
                      + Enter Expense
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredExpenses.map(item => {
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
                          {!isVisitorView && (
                            <button
                              onClick={() => handleDeleteExpense(item.id)}
                              aria-label="Delete expense"
                              className="w-8 h-8 rounded-full text-[#94A3B8] hover:text-red-500 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'map' && (
          <div className="space-y-4">
            <TripMap
              trip={{
                ...trip,
                origin: trip?.origin || routeStops[0]?.name || '',
                routeSummary:
                  trip?.routeSummary ||
                  `${trip?.origin ? `${trip.origin} → ` : ''}${destination}`,
                totalDistanceKm,
                itinerary: normalizedDays,
                stops: routeStops
              }}
            />

            <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-base text-[#1A1D29]">🧭 Day-by-Day Route</h3>
                  <p className="text-xs text-[#8B93A5]">Total planned distance: {totalDistanceKm} km</p>
                </div>
                <span className="px-3 py-1 rounded-full bg-blue-50 text-[#0072FF] text-xs font-bold">
                  {daysCount} Days
                </span>
              </div>
              <div className="space-y-3">
                {normalizedDays.map(d => (
                  <div key={d.day} className="flex items-start gap-3">
                    <div className="w-7 h-7 rounded-full bg-[#0072FF] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {d.day}
                    </div>
                    <div className="flex-1 bg-[#F8FAFF] border border-[#E6EAF2] rounded-2xl p-3">
                      <div className="font-semibold text-sm text-[#1A1D29]">{d.route}</div>
                      <div className="text-xs text-[#8B93A5] mt-0.5">
                        {d.title} {d.distanceKm > 0 ? `• ${d.distanceKm} km` : ''}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'photos' && (
          <TripPhotosTab
            tripId={tripId}
            destination={destination}
            readOnly={isVisitorView}
            stopPhotos={(() => {
              const collected: Array<{ url: string; label?: string }> = []
              const seen = new Set<string>()
              const addPhoto = (url?: string, label?: string) => {
                if (!url || seen.has(url)) return
                seen.add(url)
                collected.push({ url, label })
              }
              if (Array.isArray(trip?.photos)) {
                trip.photos.forEach((u: string, i: number) =>
                  addPhoto(u, `${destination} · Photo ${i + 1}`)
                )
              }
              routeStops.forEach((s) => {
                if (s.image) addPhoto(s.image, `${s.name} • Day ${s.day}`)
              })
              if (collected.length === 0 && (trip?.coverImage || matchedMeta?.coverImage)) {
                addPhoto(trip?.coverImage || matchedMeta?.coverImage, destination)
              }
              return collected
            })()}
          />
        )}

        {activeTab === 'nearby' && (
          <TripNearbyTab
            tripId={tripId}
            destination={destination}
            country={country}
            route={
              trip?.routeSummary ||
              trip?.route ||
              (trip?.origin ? `${trip.origin} → ${destination}` : destination)
            }
            existingItineraryPlaces={Array.from(
              new Set([
                ...routeStops.map(s => s.name),
                ...normalizedDays.flatMap(d => [
                  ...d.route.split('→').map(s => s.trim()).filter(Boolean),
                  ...d.activities
                ]),
                ...nearbyPlaces
              ])
            )}
            onSelectPlaceToVisit={(place, added) => {
              showToast(
                added
                  ? `✓ Added "${place.name}" to places you plan to visit`
                  : `Removed "${place.name}" from visit list`
              )
            }}
          />
        )}

        {activeTab === 'notes' && (
          <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-4 shadow-sm">
            <textarea
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder={`Add notes for ${trip?.title || destination}...`}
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

      <AddExpenseModal
        isOpen={isAddExpenseModalOpen}
        onClose={() => setIsAddExpenseModalOpen(false)}
        onAddExpense={handleAddExpense}
        tripDestination={destination}
        days={normalizedDays.map(d => ({ day: d.day, title: d.title }))}
      />
    </div>
  )
}
