import { useState, useEffect } from 'react'
import { ArrowLeft, ArrowUp, X, Search, MapPin, Route } from 'lucide-react'
import { askTravelAI } from '../services/travelAI'
import { exportTripToPDF } from '../utils/exportTripPDF'
import MarkdownMessage from './MarkdownMessage'
import { parseNaturalRouteText } from '../lib/routeParser'
import { addOngoingTripInStorage } from '../lib/tripStorage'
import { useAuth } from '../hooks/useAuth'
import PlannerBuddyPicker from './PlannerBuddyPicker'
import { sendTripBuddyInvite, type TravelerBuddyAccount } from '../lib/tripBuddies'

type StopRole = {
  name: string
  stopType: 'destination' | 'sightseeing'
}

type Trip = {
  destinations: string[]
  origin?: string
  tripScope?: 'single' | 'multi'
  roundTrip?: boolean
  waypoints?: StopRole[]
  startDate: string
  endDate: string
  name: string
  coverPhoto?: string
}

interface AITripPlannerProps {
  onClose?: () => void
  onCreated?: (trip: any) => void
  initialDest?: string
  initialTrip?: Trip
  initialTripId?: string
  defaultTab?: 'plan' | 'tracked'
}

export default function AITripPlanner({ onClose, onCreated, initialDest, initialTrip }: AITripPlannerProps = {}) {
  const { user } = useAuth()
  const [step, setStep] = useState<'search' | 'details' | 'plan' | 'track'>(initialTrip ? 'plan' : 'search')
  const [search, setSearch] = useState('')
  const [trip, setTrip] = useState<Trip>(initialTrip || {
    destinations: [initialDest || 'Colombia'],
    origin: 'Pune',
    tripScope: 'single',
    roundTrip: true,
    waypoints: [{ name: initialDest || 'Colombia', stopType: 'destination' }],
    startDate: '2026-12-06',
    endDate: '',
    name: initialDest || 'Colombia'
  })
  const [showMenu, setShowMenu] = useState(false)
  const [itinerary, setItinerary] = useState('')
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<'plan' | 'track'>('plan')
  const [toast, setToast] = useState<string | null>(null)
  const [travelTrackerEnabled, setTravelTrackerEnabled] = useState(true)
  const [showAddModal, setShowAddModal] = useState<string | null>(null)
  const [addInput, setAddInput] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [showRoutePaste, setShowRoutePaste] = useState(false)
  const [routePasteText, setRoutePasteText] = useState('')
  const [selectedBuddies, setSelectedBuddies] = useState<TravelerBuddyAccount[]>([])
  const [showBuddyPicker, setShowBuddyPicker] = useState(false)

  const allDest = [
    'Jagannath Temple, Puri',
    'Kolkata',
    'Darjeeling',
    'Nepal (Kathmandu)',
    'Ram Mandir, Ayodhya',
    'Varanasi',
    'Colombia',
    'Bali',
    'Kerala',
    'Japan',
    'Italy',
    'Thailand',
    'Pune',
    'Mumbai',
    'Goa',
    'Kedarnath',
    'Dubai',
    'Singapore',
    'Paris',
    'Manali',
    'Kashmir'
  ]
  const filtered = allDest.filter(d => d.toLowerCase().includes(search.toLowerCase()))

  useEffect(() => {
    if (initialDest) {
      setTrip(prev => ({
        ...prev,
        destinations: [initialDest],
        waypoints: [{ name: initialDest, stopType: 'destination' }],
        name: initialDest
      }))
    }
  }, [initialDest])

  const showToastMsg = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 3000)
  }

  const originCity = (trip.origin || 'Pune').trim() || 'Pune'
  const activeScope = trip.tripScope || (trip.destinations.length > 1 ? 'multi' : 'single')
  const activeWaypoints: StopRole[] =
    trip.waypoints && trip.waypoints.length === trip.destinations.length
      ? trip.waypoints
      : trip.destinations.map(d => ({ name: d, stopType: 'destination' }))

  const addOrSetDestination = (placeName: string, stopType: 'destination' | 'sightseeing' = 'destination') => {
    const clean = placeName.trim()
    if (!clean) return
    setTrip(prev => {
      const scope = prev.tripScope || 'single'
      if (scope === 'single') {
        return {
          ...prev,
          destinations: [clean],
          waypoints: [{ name: clean, stopType: 'destination' }],
          name: clean
        }
      }
      if (prev.destinations.some(d => d.toLowerCase() === clean.toLowerCase())) {
        return prev
      }
      const nextDests = [...prev.destinations, clean]
      const currentWps =
        prev.waypoints && prev.waypoints.length === prev.destinations.length
          ? prev.waypoints
          : prev.destinations.map(d => ({ name: d, stopType: 'destination' as const }))
      const nextWps = [...currentWps, { name: clean, stopType }]
      return {
        ...prev,
        destinations: nextDests,
        waypoints: nextWps,
        name:
          prev.name === 'Colombia' || prev.destinations.length === 0
            ? nextDests.join(' → ')
            : nextDests.length >= 2
              ? nextDests.join(' → ')
              : clean
      }
    })
  }

  const applyPastedRoute = () => {
    const parsed = parseNaturalRouteText(routePasteText, originCity)
    if (parsed.stops.length === 0) {
      showToastMsg('Could not detect place names — try "Stop 1, Stop 2" or "via ..."')
      return
    }
    const nextDests = parsed.stops.map(s => s.name)
    setTrip(prev => ({
      ...prev,
      origin: parsed.origin || prev.origin || 'Pune',
      tripScope: parsed.stops.length >= 2 ? 'multi' : prev.tripScope || 'single',
      roundTrip: parsed.roundTrip ?? prev.roundTrip ?? true,
      destinations: nextDests,
      waypoints: parsed.stops.map(s => ({ name: s.name, stopType: s.stopType })),
      name: nextDests.join(' → ')
    }))
    setShowRoutePaste(false)
    showToastMsg(`Loaded ${parsed.stops.length} stops into your circuit!`)
  }

  const createItinerary = async () => {
    if (loading) return
    if (trip.startDate && trip.endDate && new Date(trip.endDate).getTime() < new Date(trip.startDate).getTime()) {
      setErrorMsg('End date is before start date. Please update your trip dates first.')
      showToastMsg('End date cannot be before start date')
      return
    }

    const requestedDays =
      trip.startDate && trip.endDate
        ? Math.max(
            1,
            Math.round((new Date(trip.endDate).getTime() - new Date(trip.startDate).getTime()) / 86400000) + 1
          )
        : null

    setLoading(true)
    setErrorMsg(null)
    setShowMenu(false)
    try {
      const daysText = requestedDays ? `${requestedDays} days (${trip.startDate} to ${trip.endDate})` : `5 days starting ${trip.startDate}`
      const isRoundTrip = trip.roundTrip !== false
      const orderedStopsDescription = activeWaypoints
        .map((w, i) => `${i + 1}. ${w.name} (${w.stopType === 'sightseeing' ? 'Sightseeing / En-route Stop' : 'Main Destination Stay'})`)
        .join('; ')
      const routeChainText = [originCity, ...trip.destinations, ...(isRoundTrip ? [originCity] : [])].join(' → ')

      const prompt = `Create a comprehensive, realistic day-wise travel itinerary and INR (₹) cost breakdown from ${originCity} covering ${routeChainText} for ${daysText}.
TRIP SCOPE: ${activeScope === 'multi' ? `MULTI-STOP CIRCUIT (${trip.destinations.length} ordered stops: ${orderedStopsDescription})` : `SINGLE DESTINATION (${trip.destinations[0] || trip.name})`}
RETURN TO ORIGIN (${originCity}): ${isRoundTrip ? 'Yes' : 'No (one-way)'}
HONESTY & REALISM CHECK: First check if visiting all stops in sequence (${routeChainText}) is realistically possible within ${daysText}. If the destinations cannot realistically be covered in those days, clearly explain why at the top under "### ⚠️ Trip Reality Check" and build the itinerary using the REAL minimum number of days and REAL INR (₹) budget needed instead of cramming.
GEOGRAPHIC CLUSTERING: Visit every listed stop in exact order without skipping sightseeing stops, and group nearby sights within the same zone each day.
Include for each Day (Day 1, Day 2, ... without repeating any day): Morning / Afternoon / Evening activities, transit route & approximate km, local food recommendations, and a compact Markdown budget table whose itemized costs add up cleanly to the total.`
      const ans = await askTravelAI(prompt, [], {
        mode: 'chat',
        tripMeta: {
          origin: originCity,
          destination: trip.destinations.join(' → ') || trip.name,
          waypoints: activeWaypoints,
          roundTrip: isRoundTrip,
          tripScope: activeScope,
          days: requestedDays || 5,
        }
      })
      if (!ans) {
        throw new Error('TravelAI returned an empty response. Please try again.')
      }
      setItinerary(ans)

      // Auto-save trip into ongoing storage
      try {
        const newTrip = {
          id: 'trip_' + Date.now(),
          origin: originCity,
          destination: trip.destinations.join(' → ') || trip.name,
          destinations: trip.destinations,
          waypoints: activeWaypoints,
          tripScope: activeScope,
          returnToOrigin: isRoundTrip,
          routeSummary: routeChainText,
          title: `${trip.name} Realistic Itinerary`,
          fromCity: originCity,
          duration: requestedDays ? `${requestedDays} days (${trip.startDate} to ${trip.endDate})` : '5 days',
          totalBudget: 'See AI Breakdown',
          actualSpent: 0,
          status: 'Planned',
          completedDays: [],
          rawText: ans,
          savedAt: new Date().toISOString()
        }
        addOngoingTripInStorage(newTrip)
        window.dispatchEvent(new Event('storage'))
        showToastMsg('Itinerary created & saved to Ongoing Journeys! 🚩')
      } catch {}
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not generate a real itinerary right now. Please verify your destinations and dates and try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleExportPDF = () => {
    if (!itinerary && !trip.name) return
    exportTripToPDF({
      destination: trip.name,
      title: `${trip.name} Itinerary & Tracker`,
      duration: trip.endDate ? `${trip.startDate} to ${trip.endDate}` : '5 days',
      rawText: itinerary || `Day-wise itinerary for ${trip.name} starting ${trip.startDate}`,
      status: 'Planned'
    })
    showToastMsg('PDF Itinerary Downloaded! 📄')
  }

  const shareTrip = () => {
    if (navigator.share) {
      navigator.share({
        title: `${trip.name} Trip`,
        text: `Check out my upcoming trip to ${trip.name} on TravelMate!`,
        url: window.location.href
      }).catch(() => {})
    } else {
      navigator.clipboard?.writeText(window.location.href)
      showToastMsg('Trip link copied to clipboard! 📋')
    }
  }

  const daysLeft = Math.max(
    0,
    Math.ceil((new Date(trip.startDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
  )
  const daysString = String(daysLeft).padStart(2, '0')

  const formattedStartDate = trip.startDate
    ? new Date(trip.startDate).toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      }).toUpperCase()
    : 'SUN 6 DEC 2026'

  const formattedEndDate = trip.endDate
    ? new Date(trip.endDate).toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      }).toUpperCase()
    : ''

  // STEP 1: Search Destinations
  if (step === 'search') {
    const isMulti = activeScope === 'multi'
    const isRoundTrip = trip.roundTrip !== false
    return (
      <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 flex flex-col text-slate-900 dark:text-slate-100 font-sans">
        {toast && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[2000] px-4 py-2 rounded-full bg-slate-900 text-white text-xs font-medium shadow-xl">
            {toast}
          </div>
        )}

        <header className="h-[56px] bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-4 flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => (onClose ? onClose() : null)}
            className="w-10 h-10 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full flex items-center justify-center cursor-pointer transition-colors"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="text-base font-semibold tracking-tight">New Trip</span>
        </header>

        <div className="flex-1 px-5 py-6 max-w-xl w-full mx-auto flex flex-col space-y-5">
          <h1 className="text-2xl font-bold tracking-tight">Where are you going?</h1>

          <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 space-y-4 shadow-2xs">
            {/* Segmented Scope Selector */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() =>
                  setTrip(prev => ({
                    ...prev,
                    tripScope: 'single',
                    destinations: prev.destinations.length > 0 ? [prev.destinations[0]] : ['Goa'],
                    waypoints: prev.destinations.length > 0 ? [{ name: prev.destinations[0], stopType: 'destination' }] : [{ name: 'Goa', stopType: 'destination' }]
                  }))
                }
                className={`min-h-[42px] px-3 rounded-lg text-sm font-semibold cursor-pointer transition-all whitespace-nowrap ${
                  !isMulti
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                One Place
              </button>
              <button
                type="button"
                onClick={() =>
                  setTrip(prev => ({
                    ...prev,
                    tripScope: 'multi'
                  }))
                }
                className={`min-h-[42px] px-3 rounded-lg text-sm font-semibold cursor-pointer transition-all whitespace-nowrap ${
                  isMulti
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                More Than One Place
              </button>
            </div>

            {/* Origin City */}
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                Starting City
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={trip.origin ?? 'Pune'}
                  onChange={e => setTrip({ ...trip, origin: e.target.value })}
                  placeholder="e.g. Pune"
                  className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-4 py-3 text-sm font-medium outline-none focus:border-[#0A84FF]"
                />
              </div>
            </div>

            {/* Search / Add Input */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {isMulti ? 'Add Stops in Order' : 'Destination'}
                </label>
                {isMulti && (
                  <button
                    type="button"
                    onClick={() => setShowRoutePaste(p => !p)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0A84FF] hover:text-[#0070E0] cursor-pointer"
                  >
                    <Route className="w-3.5 h-3.5" />
                    <span>{showRoutePaste ? 'Close paste' : 'Paste route'}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 focus-within:border-[#0A84FF] transition-colors">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && search.trim()) {
                      e.preventDefault()
                      addOrSetDestination(search.trim())
                      setSearch('')
                    }
                  }}
                  placeholder={isMulti ? 'Type a place & press Enter' : 'Search or type a destination'}
                  className="w-full bg-transparent outline-none text-slate-900 dark:text-white placeholder:text-slate-400 font-medium text-sm"
                  autoFocus
                />
                {search.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      addOrSetDestination(search.trim())
                      setSearch('')
                    }}
                    className="px-3 py-1 rounded-lg bg-[#0A84FF] text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    {isMulti ? 'Add' : 'Set'}
                  </button>
                )}
              </div>

              {search && filtered.length > 0 && (
                <div className="mt-2 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-slate-900 shadow-md max-h-44 overflow-y-auto z-10">
                  {filtered.map(f => (
                    <button
                      type="button"
                      key={f}
                      onClick={() => {
                        addOrSetDestination(f)
                        setSearch('')
                      }}
                      className="w-full text-left px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 last:border-0 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-sm font-medium flex items-center gap-2 transition-colors"
                    >
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{f}</span>
                    </button>
                  ))}
                </div>
              )}

              {isMulti && showRoutePaste && (
                <div className="mt-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3 space-y-2">
                  <textarea
                    value={routePasteText}
                    onChange={e => setRoutePasteText(e.target.value)}
                    placeholder="Visit Jagannath Temple then Nepal via sightseeing Kolkata and Darjeeling and return through Ram Mandir to Pune"
                    className="w-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg p-2.5 text-xs h-16 outline-none focus:border-[#0A84FF]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={applyPastedRoute}
                      className="px-4 py-1.5 rounded-lg bg-[#0A84FF] hover:bg-[#0070E0] text-white text-xs font-semibold cursor-pointer"
                    >
                      Apply Route
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Ordered Destination List */}
            {trip.destinations.length > 0 && (
              <div className="space-y-2">
                {trip.destinations.map((d, i) => {
                  const wpRole = activeWaypoints[i]?.stopType || 'destination'
                  return (
                    <div
                      key={`${d}_${i}`}
                      className="border border-slate-200/80 dark:border-slate-700/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2 bg-slate-50/90 dark:bg-slate-800/50 text-sm"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-slate-900 dark:bg-[#0A84FF] text-white text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums">
                          {i + 1}
                        </span>
                        <span className="truncate font-medium">{d}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isMulti && (
                          <>
                            <div className="inline-flex p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
                              <button
                                type="button"
                                onClick={() =>
                                  setTrip(prev => {
                                    const wps = [...activeWaypoints]
                                    wps[i] = { name: d, stopType: 'destination' }
                                    return { ...prev, waypoints: wps }
                                  })
                                }
                                className={`px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-all ${
                                  wpRole === 'destination'
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                                    : 'text-slate-500'
                                }`}
                              >
                                Main
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setTrip(prev => {
                                    const wps = [...activeWaypoints]
                                    wps[i] = { name: d, stopType: 'sightseeing' }
                                    return { ...prev, waypoints: wps }
                                  })
                                }
                                className={`px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-all ${
                                  wpRole === 'sightseeing'
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                                    : 'text-slate-500'
                                }`}
                              >
                                Sightseeing
                              </button>
                            </div>
                            <button
                              type="button"
                              disabled={i === 0}
                              onClick={() =>
                                setTrip(prev => {
                                  if (i === 0) return prev
                                  const nextD = [...prev.destinations]
                                  const nextW = [...activeWaypoints]
                                  ;[nextD[i - 1], nextD[i]] = [nextD[i], nextD[i - 1]]
                                  ;[nextW[i - 1], nextW[i]] = [nextW[i], nextW[i - 1]]
                                  return { ...prev, destinations: nextD, waypoints: nextW, name: nextD.join(' → ') }
                                })
                              }
                              className="w-8 h-8 rounded-lg hover:bg-white dark:hover:bg-slate-700 text-slate-500 flex items-center justify-center disabled:opacity-25 cursor-pointer"
                              aria-label="Move stop up"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setTrip(prev => {
                              const nextD = prev.destinations.filter((_, idx) => idx !== i)
                              const nextW = activeWaypoints.filter((_, idx) => idx !== i)
                              return { ...prev, destinations: nextD, waypoints: nextW }
                            })
                          }
                          className="w-8 h-8 rounded-lg hover:bg-white dark:hover:bg-slate-700 text-slate-400 hover:text-red-500 flex items-center justify-center cursor-pointer"
                          aria-label="Remove stop"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {/* Return Toggle */}
            <div className="flex items-center justify-between pt-1">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Return to {originCity}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={isRoundTrip}
                onClick={() => setTrip({ ...trip, roundTrip: !isRoundTrip })}
                className={`w-11 h-6 rounded-full relative transition-colors cursor-pointer ${
                  isRoundTrip ? 'bg-[#0A84FF]' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow-xs transition-transform ${
                    isRoundTrip ? 'right-0.5' : 'left-0.5'
                  }`}
                />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (trip.destinations.length > 0 && (!trip.name || trip.name === 'Colombia')) {
                setTrip({ ...trip, name: trip.destinations.join(' → ') })
              }
              setStep('details')
            }}
            disabled={isMulti ? trip.destinations.length < 2 : trip.destinations.length === 0}
            className="mt-auto w-full min-h-[48px] bg-[#FF1744] hover:bg-[#E0103A] disabled:opacity-40 text-white rounded-2xl font-semibold shadow-sm cursor-pointer transition-all text-sm"
          >
            Continue
          </button>
        </div>
      </div>
    )
  }

  // STEP 2: Details & Settings
  if (step === 'details') {
    return (
      <div className="min-h-screen bg-white text-[#0B2D3A] flex flex-col font-sans animate-in fade-in duration-150">
        <div className="flex items-center gap-4 p-4 border-b border-slate-100">
          <button
            onClick={() => setStep('search')}
            className="cursor-pointer text-xl font-bold p-1 hover:bg-slate-100 rounded-full w-8 h-8 flex items-center justify-center transition-colors"
          >
            ←
          </button>
          <b className="text-lg">{trip.name || trip.destinations[0] || 'My Trip'}</b>
        </div>

        {/* Cover Photo Area */}
        <div className="h-[140px] bg-gradient-to-b from-[#BEE9E4] to-white flex items-center justify-center relative">
          <button
            onClick={() => showToastMsg('Cover photo updated! 📸')}
            className="bg-[#0B2D3A] hover:bg-black text-white rounded-full px-4 py-2 text-sm font-semibold shadow-xs cursor-pointer transition-all"
          >
            Change cover photo
          </button>
        </div>

        {/* Details Form Cards */}
        <div className="p-4 space-y-3">
          {/* Trip dates */}
          <div className="border border-slate-200 rounded-2xl p-3 shadow-2xs">
            <div className="text-center font-bold text-sm text-[#0B2D3A]">Trip dates</div>
            <div className="flex justify-between items-center mt-2 px-2">
              <input
                type="date"
                value={trip.startDate}
                onChange={e => setTrip({ ...trip, startDate: e.target.value })}
                className="text-[#0A84FF] font-bold outline-none cursor-pointer text-sm"
              />
              <span className="text-slate-400 text-xs">→</span>
              <input
                type="date"
                value={trip.endDate}
                onChange={e => setTrip({ ...trip, endDate: e.target.value })}
                placeholder="End date"
                className="text-[#0A84FF] font-bold text-right outline-none cursor-pointer text-sm"
              />
            </div>
          </div>

          {/* Name your trip */}
          <div className="border border-slate-200 rounded-2xl px-4 py-3 shadow-2xs">
            <div className="text-xs text-slate-500 font-medium">Name your trip</div>
            <input
              value={trip.name}
              onChange={e => setTrip({ ...trip, name: e.target.value })}
              className="font-bold w-full outline-none text-base text-[#0B2D3A] mt-0.5"
            />
          </div>

          {/* Travel Buddies */}
          <div className="space-y-2">
            <div
              onClick={() => setShowBuddyPicker((prev) => !prev)}
              className="border border-slate-200 rounded-2xl px-4 py-4 flex justify-between items-center cursor-pointer hover:bg-slate-50 shadow-2xs transition-colors"
            >
              <div>
                <span className="font-semibold text-sm block">Travel Buddies</span>
                <span className="text-xs text-slate-500">
                  {selectedBuddies.length > 0
                    ? `${selectedBuddies.length} selected: ${selectedBuddies.map((b) => b.fullName).join(', ')}`
                    : 'Invite TravelMate accounts to join this trip'}
                </span>
              </div>
              <span className="text-[#0A84FF] text-xl font-bold">
                {showBuddyPicker ? '−' : '+'}
              </span>
            </div>
            {showBuddyPicker && (
              <PlannerBuddyPicker
                selectedBuddies={selectedBuddies}
                onChange={setSelectedBuddies}
              />
            )}
          </div>

          {/* Who can see this trip? */}
          <div className="border border-slate-200 rounded-2xl px-4 py-4 flex justify-between items-center shadow-2xs">
            <span className="font-semibold text-sm">Who can see this trip?</span>
            <span className="text-[#0A84FF] font-semibold text-sm">Followers</span>
          </div>

          {/* Travel Tracker Switch */}
          <div
            onClick={() => setTravelTrackerEnabled(!travelTrackerEnabled)}
            className="border border-slate-200 rounded-2xl px-4 py-4 flex justify-between items-center cursor-pointer shadow-2xs"
          >
            <span className="font-semibold text-sm">Travel Tracker</span>
            <span
              className={`w-11 h-6 rounded-full relative transition-colors ${
                travelTrackerEnabled ? 'bg-[#0A84FF]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`absolute top-0.5 w-5 h-5 bg-white rounded-full transition-transform shadow-xs ${
                  travelTrackerEnabled ? 'right-0.5' : 'left-0.5'
                }`}
              />
            </span>
          </div>
        </div>

        {/* Create Trip CTA */}
        <div className="p-4 mt-auto">
          <button
            onClick={() => {
              const tripPayload = {
                ...trip,
                id: `trip_${Date.now()}`,
                destination: trip.destinations[0] || trip.name || 'Trip',
                title: trip.name || trip.destinations[0] || 'Trip',
                status: 'Ongoing',
              }
              addOngoingTripInStorage(tripPayload)
              if (selectedBuddies.length > 0) {
                Promise.allSettled(
                  selectedBuddies.map((buddy) =>
                    sendTripBuddyInvite({
                      trip: tripPayload,
                      isOngoing: true,
                      recipient: buddy,
                    })
                  )
                )
                  .then(() => {
                    showToastMsg(`Trip invites sent to ${selectedBuddies.length} buddy${selectedBuddies.length === 1 ? '' : 'ies'}!`)
                  })
                  .catch(() => {})
              }
              if (onCreated) {
                onCreated(tripPayload)
              }
              setStep('plan')
            }}
            className="w-full bg-[#FF1744] hover:bg-[#E0103A] text-white rounded-full py-4 font-bold shadow-md cursor-pointer transition-all text-base"
          >
            Create trip
          </button>
        </div>
      </div>
    )
  }

  // STEP 3 & 4: Plan & Track Hero Screen
  return (
    <div className="min-h-screen bg-black flex flex-col relative font-sans animate-in fade-in duration-150">
      {/* Toast Alert */}
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[2000] px-4 py-2.5 rounded-full bg-slate-900 text-white text-xs font-semibold shadow-2xl flex items-center gap-2 border border-white/10 animate-in fade-in slide-in-from-top-2 duration-150">
          <span>{toast}</span>
        </div>
      )}

      {/* Hero Cover Top Area */}
      <div className="h-[46vh] sm:h-[52vh] bg-gradient-to-b from-[#2C3E50] via-[#1A252F] to-[#0B2D3A] relative overflow-hidden">
        {/* Top Floating App Bar */}
        <div className="absolute top-4 left-4 right-4 flex justify-between items-center text-white z-20">
          <button
            onClick={() => setStep('details')}
            className="w-9 h-9 bg-white text-black rounded-full flex items-center justify-center font-bold shadow-md cursor-pointer hover:bg-slate-100 transition-colors"
            title="Back to Details"
          >
            ←
          </button>

          <div className="text-center">
            <div className="text-[11px] font-medium opacity-80">{user?.displayName || user?.user_metadata?.full_name || user?.user_metadata?.name || 'Traveler'}</div>
            <b className="text-sm tracking-wide block truncate max-w-[200px]">{trip.name}</b>
          </div>

          <button
            onClick={() => setShowMenu(!showMenu)}
            className="w-9 h-9 bg-white text-black rounded-full flex items-center justify-center font-bold shadow-md cursor-pointer hover:bg-slate-100 transition-colors"
            title="Menu"
          >
            ☰
          </button>
        </div>

        {/* Countdown Center Display when tab === 'track' */}
        {tab === 'track' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-white px-4 z-10 animate-in fade-in duration-200">
            <div className="flex gap-2.5">
              <div className="bg-white text-[#0B2D3A] w-14 h-16 flex items-center justify-center text-3xl font-extrabold rounded-2xl shadow-xl">
                {daysString[0] || 0}
              </div>
              <div className="bg-white text-[#0B2D3A] w-14 h-16 flex items-center justify-center text-3xl font-extrabold rounded-2xl shadow-xl">
                {daysString[1] || 6}
              </div>
            </div>
            <div className="mt-2.5 font-bold text-base drop-shadow-sm">nights until your trip starts...</div>
            <button
              onClick={shareTrip}
              className="mt-3.5 bg-white hover:bg-slate-100 text-[#0B2D3A] font-bold rounded-full px-5 py-2 text-sm shadow-md cursor-pointer transition-all"
            >
              Share your trip
            </button>
          </div>
        )}
      </div>

      {/* Bottom Sheet Sliding Up */}
      <div className="bg-white rounded-t-[24px] -mt-6 flex-1 p-4 pb-28 text-[#0B2D3A] relative z-10 shadow-2xl overflow-y-auto">
        <div className="w-10 h-1 bg-gray-300 rounded-full mx-auto mb-4" />

        {tab === 'plan' ? (
          <>
            {/* Trip Starts Row */}
            <div className="flex justify-between items-center mb-4">
              <div className="flex gap-2.5 items-center">
                <div className="w-8 h-8 bg-[#0B2D3A] rounded-full flex items-center justify-center text-white text-sm shadow-xs">
                  ⌂
                </div>
                <div>
                  <b className="text-sm block text-[#0B2D3A]">Trip starts</b>
                  <div className="text-xs text-gray-500 uppercase">{formattedStartDate}</div>
                </div>
              </div>
              <div className="text-xs border border-slate-200 rounded-full px-3 py-1 font-semibold text-slate-600 bg-slate-50">
                {trip.endDate ? formattedEndDate : 'Never-ending'}
              </div>
            </div>

            {/* Quick action cards when no itinerary yet */}
            {!itinerary && !loading && (
              <div className="space-y-3 mb-4">
                {[1, 2, 3].map(i => (
                  <div
                    key={i}
                    onClick={() => createItinerary()}
                    className="bg-[#F2F2F2] hover:bg-slate-200/80 rounded-2xl h-16 flex items-center justify-between px-3 cursor-pointer transition-all"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-gray-300 rounded-xl flex items-center justify-center text-base font-bold text-gray-600">
                        {i}
                      </div>
                      <span className="text-xs font-semibold text-gray-700">
                        Day {i} • Tap to generate AI schedule
                      </span>
                    </div>
                    <span className="text-xs font-bold text-[#0A84FF] px-2 py-1">Auto-plan →</span>
                  </div>
                ))}

                <button
                  onClick={createItinerary}
                  className="w-full bg-[#0B2D3A] hover:bg-black text-white rounded-2xl py-3.5 font-bold text-sm cursor-pointer shadow-md transition-all flex items-center justify-center gap-2"
                >
                  <span>✨</span>
                  <span>Create Day-wise AI Itinerary</span>
                </button>
              </div>
            )}

            {/* Loading Indicator */}
            {loading && (
              <div className="p-4 bg-gray-100 rounded-2xl text-center text-sm font-semibold text-slate-700 animate-pulse flex items-center justify-center gap-2 mb-4">
                <span className="w-4 h-4 border-2 border-slate-700 border-t-transparent rounded-full animate-spin" />
                <span>Checking feasibility & creating itinerary for {trip.name}...</span>
              </div>
            )}

            {/* Honest Error Notice */}
            {errorMsg && !loading && (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 font-medium mb-4">
                ⚠️ {errorMsg}
              </div>
            )}

            {/* Itinerary Display */}
            {itinerary && (
              <div className="space-y-3 mb-4">
                <div className="p-4 bg-[#0B2D3A] text-white rounded-2xl shadow-lg">
                  <MarkdownMessage content={itinerary} />
                </div>

                {/* Itinerary Actions */}
                <div className="flex gap-2">
                  <button
                    onClick={handleExportPDF}
                    className="flex-1 bg-white hover:bg-slate-50 border border-slate-300 text-[#0B2D3A] font-bold rounded-xl py-3 text-xs sm:text-sm shadow-xs cursor-pointer transition-all flex items-center justify-center gap-1.5"
                  >
                    <span>📄</span>
                    <span>Export to PDF</span>
                  </button>
                  <button
                    onClick={createItinerary}
                    className="px-4 bg-[#0B2D3A] hover:bg-black text-white font-bold rounded-xl py-3 text-xs sm:text-sm shadow-xs cursor-pointer transition-all flex items-center justify-center gap-1"
                  >
                    <span>🔄</span>
                    <span>Regenerate</span>
                  </button>
                </div>
              </div>
            )}

            {/* Popup Menu */}
            {showMenu && (
              <div className="fixed bottom-24 right-4 bg-white border border-slate-200 rounded-2xl shadow-2xl w-56 py-1.5 z-40 text-[#0B2D3A] animate-in fade-in slide-in-from-bottom-2 duration-150">
                <button
                  onClick={() => {
                    setShowAddModal('destination')
                    setShowMenu(false)
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs sm:text-sm hover:bg-slate-50 cursor-pointer font-medium"
                >
                  📍 Add a destination
                </button>
                <button
                  onClick={() => {
                    setShowAddModal('flight')
                    setShowMenu(false)
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs sm:text-sm hover:bg-slate-50 cursor-pointer font-medium"
                >
                  ✈️ Add a flight
                </button>
                <button
                  onClick={() => {
                    setShowAddModal('stay')
                    setShowMenu(false)
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs sm:text-sm hover:bg-slate-50 cursor-pointer font-medium"
                >
                  🏨 Add a stay
                </button>
                <button
                  onClick={() => {
                    setShowAddModal('spot')
                    setShowMenu(false)
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs sm:text-sm hover:bg-slate-50 cursor-pointer font-medium"
                >
                  📌 Add a spot
                </button>
                <button
                  onClick={createItinerary}
                  className="w-full text-left px-4 py-2.5 text-xs sm:text-sm font-bold text-[#0A84FF] hover:bg-blue-50 cursor-pointer border-t border-slate-100"
                >
                  ✨ Create itinerary
                </button>
                {itinerary && (
                  <button
                    onClick={() => {
                      handleExportPDF()
                      setShowMenu(false)
                    }}
                    className="w-full text-left px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer border-t border-slate-100"
                  >
                    📄 Export to PDF
                  </button>
                )}
              </div>
            )}

            {/* Floating Action Button '+' / '✕' */}
            <button
              onClick={() => setShowMenu(!showMenu)}
              className="fixed bottom-20 right-4 w-12 h-12 bg-[#0B2D3A] text-white rounded-full text-2xl flex items-center justify-center shadow-xl hover:scale-105 active:scale-95 transition-all cursor-pointer z-40"
              title="Add to trip"
            >
              {showMenu ? '✕' : '+'}
            </button>
          </>
        ) : (
          /* TAB 2: TRACK */
          <div className="space-y-4">
            <div className="bg-[#0B2D3A] rounded-2xl p-5 text-white text-center shadow-md">
              <b className="text-base block">
                Tracking will start on{' '}
                {trip.startDate
                  ? new Date(trip.startDate).toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'long'
                    })
                  : '6 December'}
              </b>
              <div className="text-sm opacity-70 mt-1">
                Come back then to add photos, videos and write about your journey.
              </div>
            </div>

            {/* Live Tracking Actions */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
              <div className="flex justify-between items-center">
                <b className="text-sm text-[#0B2D3A]">Trip Progress</b>
                <span className="text-xs font-bold text-[#0A84FF] bg-blue-50 px-2.5 py-1 rounded-full">
                  Ready to go 🧳
                </span>
              </div>
              <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                <div className="w-1/4 h-full bg-[#0A84FF] rounded-full" />
              </div>
              <p className="text-xs text-slate-500">
                Destinations: {trip.destinations.join(' • ')}
              </p>
            </div>

            {/* Export Itinerary PDF button in track mode */}
            {itinerary && (
              <button
                onClick={handleExportPDF}
                className="w-full bg-white hover:bg-slate-50 border border-slate-300 text-[#0B2D3A] font-bold rounded-2xl py-3.5 text-sm shadow-xs cursor-pointer transition-all flex items-center justify-center gap-2"
              >
                <span>📄</span>
                <span>Export PDF Itinerary</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Add Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/60 z-[3000] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-5 w-full max-w-sm text-[#0B2D3A] space-y-4">
            <div className="flex justify-between items-center">
              <b className="text-base capitalize">Add a {showAddModal}</b>
              <button
                onClick={() => {
                  setShowAddModal(null)
                  setAddInput('')
                }}
                className="text-slate-400 hover:text-black cursor-pointer font-bold"
              >
                ✕
              </button>
            </div>
            <input
              value={addInput}
              onChange={e => setAddInput(e.target.value)}
              placeholder={`Enter ${showAddModal} name or details...`}
              className="w-full border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none"
              autoFocus
            />
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setShowAddModal(null)
                  setAddInput('')
                }}
                className="flex-1 py-2 text-xs font-bold border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (addInput.trim()) {
                    if (showAddModal === 'destination') {
                      setTrip(prev => ({
                        ...prev,
                        destinations: [...prev.destinations, addInput.trim()]
                      }))
                    }
                    showToastMsg(`Added ${showAddModal}: ${addInput}! ✓`)
                  }
                  setShowAddModal(null)
                  setAddInput('')
                }}
                className="flex-1 py-2 text-xs font-bold bg-[#0B2D3A] text-white rounded-xl hover:bg-black cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fixed Bottom Switcher: Plan | Track */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 bg-[#1A1A1A] rounded-full p-1 flex shadow-2xl z-50 border border-white/10">
        <button
          onClick={() => setTab('plan')}
          className={`px-6 py-1.5 rounded-full text-sm font-semibold transition-all cursor-pointer ${
            tab === 'plan' ? 'bg-white text-black shadow-xs font-bold' : 'text-white/60 hover:text-white'
          }`}
        >
          Plan
        </button>
        <button
          onClick={() => setTab('track')}
          className={`px-6 py-1.5 rounded-full text-sm font-semibold transition-all cursor-pointer ${
            tab === 'track' ? 'bg-white text-black shadow-xs font-bold' : 'text-white/60 hover:text-white'
          }`}
        >
          Track
        </button>
      </div>
    </div>
  )
}
