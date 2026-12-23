import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ArrowLeftRight,
  X,
  MapPin,
  Navigation,
  Route,
  Plus,
  Minus,
  Car,
  TrainFront,
  Plane,
  Bus,
  User,
  Users,
  FileDown,
  Lightbulb,
  AlertTriangle,
  Check,
  Compass,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Calendar,
  Utensils,
  Clock
} from 'lucide-react'
import { askTravelAI, TripMetaWaypoint } from '../hooks/useTravelAI'
import { exportTripToPDF } from '../utils/exportTripPDF'
import { getTripMeta, TRIP_REGISTRY } from '../data/tripRegistry'
import { getAccurateTripDistanceKm, parseDistanceNumber } from '../lib/geoDistance'
import { parseTripBudgetAmount } from '../lib/tripBudget'
import { parseNaturalRouteText, ParsedRouteStop } from '../lib/routeParser'
import { addOngoingTripInStorage } from '../lib/tripStorage'
import PlannerBuddyPicker from '../components/PlannerBuddyPicker'
import { sendTripBuddyInvite, type TravelerBuddyAccount } from '../lib/tripBuddies'
import plannerBannerImg from '../assets/images/planner_expedition_banner_1797248832105.jpg'
import {
  fetchLocalGuideFromAI,
  getInstantLocalGuide,
  LocalGuideBrief,
  LocalGuideCorridorPreset,
  LocalGuideStopSuggestion
} from '../lib/localGuideSuggestions'

type TripStop = {
  name: string
  lat: number
  lng: number
  day: number
  km: number
  image?: string
}

export type HourlyStep = {
  time: string
  endTime?: string
  title: string
  location?: string
  checkpoint?: string
  guidance: string
  costInr?: number
}

type StrictDay = {
  day: number
  title: string
  route: string
  distanceKm: number
  cost: number
  activities: string[]
  tip: string
  hourlySchedule?: HourlyStep[]
  stops?: TripStop[]
}

type StrictResult = {
  feasible?: boolean
  mismatchNotice?: string
  mismatchReasons?: string[]
  requestedDays?: number
  requestedBudget?: number
  routeSummary?: string
  permitsRequired?: string
  bestTimeTip?: string
  localGuideTips?: string[]
  localFoodsToTry?: string[]
  days: StrictDay[]
  stops?: TripStop[]
  totalCost: number
  totalDistanceKm: number
  daysCount?: number
  origin?: string
  destination?: string
  destinations?: string[]
  waypoints?: TripMetaWaypoint[]
  tripScope?: 'single' | 'multi'
  returnToOrigin?: boolean
  mode?: string
  budgetType?: string
  totalBudget?: number
  travelers?: string
  destinationCountry?: string
  destinationCountryCode?: string
  destinationFlag?: string
}

export default function AITripPlannerNewScreen({
  onClose,
  onStartJourney
}: {
  onClose: () => void
  onStartJourney: (t: any) => void
}) {
  const [step, setStep] = useState(0)
  const [form, setForm] = useState({
    experienceLevel: 'beginner' as 'beginner' | 'experienced',
    tripScope: 'single' as 'single' | 'multi',
    destination: '',
    origin: 'Pune', // Origin City
    roundTrip: true,
    waypoints: [
      { id: 'wp_1', name: '', stopType: 'destination' },
      { id: 'wp_2', name: '', stopType: 'sightseeing' }
    ] as ParsedRouteStop[],
    startDate: '',
    endDate: '',
    mode: 'Car', // Car | Train | Flight | Bus
    budgetType: '', // '' = not selected, must select one
    budget: '', // amount user enters
    travelers: '2',
    interests: 'Culture, Food, Nature',
    hasOwn: 'no',
    ownItinerary: ''
  })
  const [quickRouteInput, setQuickRouteInput] = useState('')
  const [showRouteHelper, setShowRouteHelper] = useState(false)
  const [showHandbook, setShowHandbook] = useState(false)
  const [showGuideInExperienced, setShowGuideInExperienced] = useState(false)
  const [aiGuideBrief, setAiGuideBrief] = useState<LocalGuideBrief | null>(null)
  const [guideLoading, setGuideLoading] = useState(false)
  const [bannerImgFailed, setBannerImgFailed] = useState(false)
  const [loadingPhaseIdx, setLoadingPhaseIdx] = useState(0)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<StrictResult | null>(null)
  const [selectedBuddies, setSelectedBuddies] = useState<TravelerBuddyAccount[]>([])
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    if (!loading) {
      setLoadingPhaseIdx(0)
      return
    }
    const iv = setInterval(() => {
      setLoadingPhaseIdx(prev => (prev + 1) % 3)
    }, 3400)
    return () => clearInterval(iv)
  }, [loading])

  const showToastMsg = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 3000)
  }

  const validWaypoints = form.waypoints.filter(w => w.name.trim().length > 0)
  const originCity = form.origin.trim() || 'Pune'
  const effectiveDestination =
    form.tripScope === 'multi'
      ? validWaypoints.map(w => w.name.trim()).join(' → ')
      : form.destination.trim()

  const guideTargetPlace = useMemo(() => {
    if (form.tripScope === 'single') return form.destination.trim()
    const mainStop = validWaypoints.find(w => w.stopType === 'destination') || validWaypoints[0]
    return mainStop ? mainStop.name.trim() : form.destination.trim()
  }, [form.tripScope, form.destination, validWaypoints])

  const instantGuideBrief = useMemo(
    () => getInstantLocalGuide(originCity, guideTargetPlace),
    [originCity, guideTargetPlace]
  )

  const activeGuideBrief: LocalGuideBrief | null = useMemo(() => {
    if (instantGuideBrief) return instantGuideBrief
    if (aiGuideBrief && aiGuideBrief.destination.toLowerCase().includes(guideTargetPlace.toLowerCase().slice(0, 4))) {
      return aiGuideBrief
    }
    return aiGuideBrief
  }, [instantGuideBrief, aiGuideBrief, guideTargetPlace])

  useEffect(() => {
    const query = guideTargetPlace.trim()
    if (query.length < 3 || step !== 0) {
      setGuideLoading(false)
      if (query.length < 3) setAiGuideBrief(null)
      return
    }
    // If we already have a rich curated guide, avoid unnecessary visual jitter
    if (instantGuideBrief) {
      setGuideLoading(false)
      return
    }

    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setGuideLoading(true)
      try {
        const res = await fetchLocalGuideFromAI(originCity, query, form.mode, controller.signal)
        if (!controller.signal.aborted && res) {
          setAiGuideBrief(res)
        }
      } catch {
        // Non-blocking enrichment
      } finally {
        if (!controller.signal.aborted) {
          setGuideLoading(false)
        }
      }
    }, 550)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [originCity, guideTargetPlace, form.mode, step, instantGuideBrief])

  const isGuideStopAdded = (stopName: string) => {
    const cleanTarget = stopName.toLowerCase().split('(')[0].trim()
    if (form.tripScope === 'single') {
      return form.destination.trim().toLowerCase() === stopName.toLowerCase()
    }
    return validWaypoints.some(w => {
      const wn = w.name.trim().toLowerCase()
      return wn === stopName.toLowerCase() || (cleanTarget.length >= 4 && wn.includes(cleanTarget))
    })
  }

  const toggleGuideStop = (sug: LocalGuideStopSuggestion) => {
    const cleanTarget = sug.name.toLowerCase().split('(')[0].trim()
    const already = isGuideStopAdded(sug.name)

    setForm(prev => {
      const baseOriginDest = prev.destination.trim()
      const currentValid = prev.waypoints.filter(w => w.name.trim().length > 0)

      if (already && prev.tripScope === 'multi') {
        const remaining = currentValid.filter(w => {
          const wn = w.name.trim().toLowerCase()
          return wn !== sug.name.toLowerCase() && !(cleanTarget.length >= 4 && wn.includes(cleanTarget))
        })
        if (remaining.length <= 1) {
          return {
            ...prev,
            tripScope: 'single',
            destination: remaining[0]?.name || baseOriginDest || prev.destination,
            waypoints: remaining.length === 1
              ? [remaining[0], { id: `wp_${Date.now()}_blank`, name: '', stopType: 'sightseeing' }]
              : prev.waypoints
          }
        }
        return { ...prev, waypoints: remaining }
      }

      // Adding the suggested stop into a cohesive multi-stop circuit
      const baseStops: ParsedRouteStop[] =
        prev.tripScope === 'multi' && currentValid.length > 0
          ? [...currentValid]
          : baseOriginDest
            ? [{ id: `wp_${Date.now()}_main`, name: baseOriginDest, stopType: 'destination' }]
            : []

      const newNode: ParsedRouteStop = {
        id: `wp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: sug.name,
        stopType: sug.stopType,
        stayDays: sug.stayDays
      }

      const isReturnOption = /\b(return|exit|extension|srinagar)\b/i.test(`${sug.name} ${sug.distanceHint || ''} ${sug.whyVisit}`)
      if ((sug.role === 'enroute' || sug.role === 'nearby_region') && !isReturnOption && baseStops.length > 0) {
        // Place en-route region/city BEFORE the main destination so the route flows geographically
        const mainIdx = baseStops.findIndex(s =>
          baseOriginDest
            ? s.name.toLowerCase().includes(baseOriginDest.toLowerCase())
            : s.stopType === 'destination'
        )
        const insertAt = mainIdx !== -1 ? mainIdx : 0
        baseStops.splice(insertAt, 0, newNode)
      } else {
        baseStops.push(newNode)
      }

      return {
        ...prev,
        tripScope: 'multi',
        waypoints:
          baseStops.length >= 2
            ? baseStops
            : [...baseStops, { id: `wp_${Date.now()}_empty`, name: '', stopType: 'sightseeing' }]
      }
    })

    showToastMsg(
      already
        ? `Removed ${sug.name} from route`
        : `Added ${sug.name} to your route circuit`
    )
  }

  const applyCorridorPreset = (preset: LocalGuideCorridorPreset) => {
    const mapped: ParsedRouteStop[] = preset.stops.map((s, idx) => ({
      id: `wp_${Date.now()}_${idx}`,
      name: s.name,
      stopType: s.stopType,
      stayDays: s.stayDays
    }))
    setForm(prev => ({
      ...prev,
      tripScope: 'multi',
      waypoints:
        mapped.length >= 2
          ? mapped
          : [...mapped, { id: `wp_${Date.now()}_extra`, name: '', stopType: 'sightseeing' }]
    }))
    showToastMsg(`Applied "${preset.label}" circuit`)
  }

  const activeWaypointsPayload: TripMetaWaypoint[] =
    form.tripScope === 'multi'
      ? validWaypoints.map(w => ({
          name: w.name.trim(),
          stopType: w.stopType,
          ...(w.stayDays ? { stayDays: w.stayDays } : {})
        }))
      : effectiveDestination
        ? [{ name: effectiveDestination, stopType: 'destination' }]
        : []

  const routeChainNodes =
    form.tripScope === 'multi'
      ? [
          originCity,
          ...validWaypoints.map(w => (w.stopType === 'sightseeing' ? `${w.name.trim()} (Sightseeing)` : w.name.trim())),
          ...(form.roundTrip ? [originCity] : [])
        ]
      : [
          originCity,
          effectiveDestination || 'Destination',
          ...(form.roundTrip ? [originCity] : [])
        ]

  const addWaypoint = (name = '', stopType: 'destination' | 'sightseeing' = 'destination') => {
    setForm(prev => {
      const emptyIdx = name ? prev.waypoints.findIndex(w => !w.name.trim()) : -1
      if (emptyIdx !== -1 && name) {
        const next = [...prev.waypoints]
        next[emptyIdx] = { ...next[emptyIdx], name, stopType }
        return { ...prev, waypoints: next }
      }
      return {
        ...prev,
        waypoints: [
          ...prev.waypoints,
          { id: `wp_${Date.now()}_${prev.waypoints.length}`, name, stopType }
        ]
      }
    })
  }

  const updateWaypoint = (id: string, patch: Partial<ParsedRouteStop>) => {
    setForm(prev => ({
      ...prev,
      waypoints: prev.waypoints.map(w => (w.id === id ? { ...w, ...patch } : w))
    }))
  }

  const removeWaypoint = (id: string) => {
    setForm(prev => {
      if (prev.waypoints.length <= 2) {
        return {
          ...prev,
          waypoints: prev.waypoints.map(w => (w.id === id ? { ...w, name: '', stayDays: undefined } : w))
        }
      }
      return {
        ...prev,
        waypoints: prev.waypoints.filter(w => w.id !== id)
      }
    })
  }

  const moveWaypoint = (idx: number, dir: -1 | 1) => {
    setForm(prev => {
      const targetIdx = idx + dir
      if (targetIdx < 0 || targetIdx >= prev.waypoints.length) return prev
      const next = [...prev.waypoints]
      const temp = next[idx]
      next[idx] = next[targetIdx]
      next[targetIdx] = temp
      return { ...prev, waypoints: next }
    })
  }

  const applyNaturalRouteText = () => {
    const parsed = parseNaturalRouteText(quickRouteInput, originCity)
    if (parsed.stops.length === 0) {
      showToastMsg('Could not detect place names — try comma or "then / via" format.')
      return
    }
    setForm(prev => ({
      ...prev,
      tripScope: parsed.stops.length >= 2 ? 'multi' : prev.tripScope,
      origin: parsed.origin || prev.origin,
      roundTrip: parsed.roundTrip ?? prev.roundTrip,
      waypoints: parsed.stops.length >= 2
        ? parsed.stops
        : [
            parsed.stops[0],
            { id: `wp_${Date.now()}_extra`, name: '', stopType: 'sightseeing' }
          ],
      destination: parsed.stops.length === 1 ? parsed.stops[0].name : prev.destination
    }))
    setShowRouteHelper(false)
    showToastMsg(`Loaded ${parsed.stops.length} stops from your route!`)
  }

  const dateOrderInvalid = Boolean(
    form.startDate && form.endDate && new Date(form.endDate).getTime() < new Date(form.startDate).getTime()
  )

  const daysCount =
    form.startDate && form.endDate && !dateOrderInvalid
      ? Math.max(
          1,
          Math.round((new Date(form.endDate).getTime() - new Date(form.startDate).getTime()) / 86400000) + 1
        )
      : 0

  const travelersCountNum = Math.max(1, parseInt(form.travelers || '2', 10) || 2)

  // Total budget calculation - never let AI guess
  const totalBudget = (() => {
    const entered = parseTripBudgetAmount(form.budget)
    return form.budgetType === 'individual' ? entered * travelersCountNum : entered
  })()

  const applyDurationPreset = (presetDays: number) => {
    const baseDate = form.startDate && !Number.isNaN(new Date(form.startDate).getTime())
      ? new Date(form.startDate)
      : (() => {
          const d = new Date()
          d.setDate(d.getDate() + 1)
          return d
        })()
    const end = new Date(baseDate)
    end.setDate(baseDate.getDate() + Math.max(1, presetDays) - 1)
    const fmt = (d: Date) => {
      const y = d.getFullYear()
      const m = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      return `${y}-${m}-${day}`
    }
    setForm(prev => ({
      ...prev,
      startDate: fmt(baseDate),
      endDate: fmt(end)
    }))
  }

  const adjustTravelers = (delta: number) => {
    const next = Math.max(1, Math.min(30, travelersCountNum + delta))
    setForm(prev => ({ ...prev, travelers: String(next) }))
  }

  const applyBudgetPreset = (dailyPerPersonRate: number) => {
    const effectiveDays = Math.max(1, daysCount || 5)
    const perPersonAmount = Math.round((dailyPerPersonRate * effectiveDays) / 500) * 500
    const scope = form.budgetType || 'individual'
    const value = scope === 'group' ? perPersonAmount * travelersCountNum : perPersonAmount
    setForm(prev => ({
      ...prev,
      budgetType: scope,
      budget: String(value)
    }))
  }

  const toggleInterestTag = (tag: string) => {
    const existing = form.interests
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
    const exists = existing.some(t => t.toLowerCase() === tag.toLowerCase())
    const next = exists
      ? existing.filter(t => t.toLowerCase() !== tag.toLowerCase())
      : [...existing, tag]
    setForm(prev => ({ ...prev, interests: next.join(', ') }))
  }

  const swapOriginDestination = () => {
    if (form.tripScope !== 'single' || !form.destination.trim()) return
    setForm(prev => ({
      ...prev,
      origin: prev.destination.trim(),
      destination: prev.origin.trim() || 'Pune'
    }))
  }

  // Mode Rules + Validator
  const MODE_RULES: Record<string, string> = {
    Car: `MODE=CAR. START: "Start drive from ${originCity} by Car". BANNED: Airport, Flight, Board flight, Airplane. All travel by ROAD only. Include driving time, fuel, tolls.`,
    Train: `MODE=TRAIN. START: "Board train from ${originCity} Railway Station". BANNED: Airport, Flight, Airplane. All long travel by TRAIN.`,
    Flight: `MODE=FLIGHT. START: "Flight from ${originCity} Airport". Include airport transfer.`,
    Bus: `MODE=BUS. START: "Board bus from ${originCity} Bus Stand". BANNED: Airport, Flight, Airplane. All travel by BUS.`
  }

  function validateMode(text: string) {
    const lower = text.toLowerCase()
    if (form.mode === 'Car' && (lower.includes('airport') || lower.includes('flight') || lower.includes('airplane'))) {
      throw new Error('Mode is Car but AI used Airport/Flight')
    }
    if (form.mode === 'Train' && (lower.includes('airport') || lower.includes('flight') || lower.includes('airplane'))) {
      throw new Error('Mode is Train but AI used Airport/Flight')
    }
    if (form.mode === 'Bus' && (lower.includes('airport') || lower.includes('flight') || lower.includes('airplane'))) {
      throw new Error('Mode is Bus but AI used Airport/Flight')
    }
  }

  function repairJSON(raw: string) {
    const cleaned = String(raw || '').replace(/```json|```/gi, '').trim()
    const firstBrace = cleaned.indexOf('{')
    const lastBrace = cleaned.lastIndexOf('}')
    let text = firstBrace !== -1 && lastBrace > firstBrace
      ? cleaned.slice(firstBrace, lastBrace + 1)
      : cleaned
    text = text
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/([{,]\s*)'([^']+)'\s*:/g, '$1"$2":')
    return JSON.parse(text)
  }

  function parseItinerary(raw: string) {
    try {
      return JSON.parse(raw.trim())
    } catch {
      try {
        return repairJSON(raw)
      } catch {
        throw new Error('REPAIR_NEEDED')
      }
    }
  }

  function finalizeTrip(data: any): StrictResult {
    const requestedDays = daysCount || 1
    if (!data || !Array.isArray(data.days) || data.days.length === 0) {
      throw new Error('REPAIR_NEEDED')
    }

    const seenDayNums = new Set<number>()
    const fallbackRouteSummary =
      form.tripScope === 'multi' && validWaypoints.length >= 2
        ? [originCity, ...validWaypoints.map(w => w.name.trim()), ...(form.roundTrip ? [originCity] : [])].join(' → ')
        : form.roundTrip
          ? `${originCity} → ${effectiveDestination} → ${originCity}`
          : `${originCity} → ${effectiveDestination}`

    const filteredRawDays = data.days.filter((d: any, i: number) => {
      const dayNum = typeof d.day === 'number' ? d.day : i + 1
      if (seenDayNums.has(dayNum)) return false
      seenDayNums.add(dayNum)
      return true
    })
    const isSingleDayPlan = filteredRawDays.length === 1

    const normalizedDays: StrictDay[] = filteredRawDays.map((d: any, i: number) => {
      const dayNum = i + 1
      const rawStops: any[] = Array.isArray(d.stops) ? d.stops : []
      const normalizedStops: TripStop[] = rawStops
        .map((s: any) => ({
          name: String(s?.name || '').trim(),
          lat: Number(s?.lat),
          lng: Number(s?.lng),
          day: dayNum,
          km: typeof s?.km === 'number' ? s.km : Number(s?.km) || 0,
          image: s?.image ? String(s.image).trim() : undefined
        }))
        .filter(s => s.name && Number.isFinite(s.lat) && Number.isFinite(s.lng))

      const cleanTitle = String(d.title || `Plan in ${effectiveDestination}`)
        .replace(/^day\s*\d+\s*[:\-–—]?\s*/i, '')
        .trim() || `Plan in ${effectiveDestination}`

      const cleanActivities: string[] = Array.isArray(d.activities)
        ? d.activities.map((a: any) => String(a || '').trim()).filter(Boolean)
        : []
      const cleanRoute = String(d.route || `${originCity} → ${effectiveDestination}`).trim()
      const cleanTip = String(d.tip || 'Start early to explore major sights comfortably.').trim()
      const dayCost = parseTripBudgetAmount(d.cost)

      let normalizedHourly: HourlyStep[] = Array.isArray(d.hourlySchedule)
        ? d.hourlySchedule
            .map((h: any): HourlyStep | null => {
              const hTitle = String(h?.title || h?.activity || '').trim()
              const hTime = String(h?.time || '').trim()
              if (!hTitle && !hTime) return null
              const hCost = parseTripBudgetAmount(h?.costInr ?? h?.cost)
              return {
                time: hTime || '08:00 AM',
                ...(h?.endTime ? { endTime: String(h.endTime).trim() } : {}),
                title: hTitle || 'Scheduled Stop',
                ...(h?.location ? { location: String(h.location).trim() } : {}),
                ...(h?.checkpoint ? { checkpoint: String(h.checkpoint).trim() } : {}),
                guidance:
                  String(h?.guidance || h?.tip || '').trim() ||
                  'Follow this step at a comfortable pace and keep water & ID handy.',
                ...(hCost > 0 ? { costInr: hCost } : {})
              }
            })
            .filter((x: HourlyStep | null): x is HourlyStep => Boolean(x))
        : []

      if (isSingleDayPlan && normalizedHourly.length === 0) {
        normalizedHourly = [
          {
            time: '05:30 AM',
            endTime: '06:30 AM',
            title: `Depart from ${originCity}`,
            location: originCity,
            checkpoint: 'Departure',
            guidance: cleanTip || 'Start early to beat traffic and reach with plenty of daylight.'
          },
          {
            time: '07:30 AM',
            endTime: '08:30 AM',
            title: cleanActivities[0] || `Arrive at ${effectiveDestination} & Breakfast`,
            location: effectiveDestination,
            checkpoint: 'Transit',
            guidance: 'Grab a fresh breakfast, hydrate, and confirm your return transport schedule.'
          },
          {
            time: '09:00 AM',
            endTime: '11:30 AM',
            title: cleanActivities[1] || `Morning Exploration at ${effectiveDestination}`,
            location: effectiveDestination,
            checkpoint: 'Sightseeing',
            guidance: 'Visit top highlights first while morning weather stays cool and trails are calm.'
          },
          {
            time: '12:00 PM',
            endTime: '01:30 PM',
            title: cleanActivities[2] || 'Lunch & Midday Recharge',
            location: effectiveDestination,
            checkpoint: 'Meal Break',
            guidance: 'Stop for authentic local food during peak afternoon sun and top up water.'
          },
          {
            time: '02:00 PM',
            endTime: '04:00 PM',
            title: cleanActivities[3] || `Afternoon Scenic Spots at ${effectiveDestination}`,
            location: effectiveDestination,
            checkpoint: 'Sightseeing',
            guidance: 'Complete final viewpoints and aim to begin wrap-up by 4:00 PM before sunset.'
          },
          {
            time: '05:30 PM',
            endTime: '08:00 PM',
            title: form.roundTrip ? `Return Journey to ${originCity}` : `Evening Wrap-up at ${effectiveDestination}`,
            location: form.roundTrip ? originCity : effectiveDestination,
            checkpoint: 'Return',
            guidance: 'Keep a 30-minute buffer for evening traffic and wrap up safely.'
          }
        ]
      }

      return {
        day: dayNum,
        title: cleanTitle,
        route: cleanRoute,
        distanceKm:
          typeof d.distanceKm === 'number' && Number.isFinite(d.distanceKm) && d.distanceKm > 0
            ? Math.round(d.distanceKm)
            : parseDistanceNumber(d.distanceKm || d.distance) || 40,
        cost: dayCost,
        activities: cleanActivities,
        tip: cleanTip,
        ...(normalizedHourly.length > 0 ? { hourlySchedule: normalizedHourly } : {}),
        stops: normalizedStops
      }
    })

    // Never silently chop days or fake-scale real costs down to match an impossible user budget.
    const realDaysCount = normalizedDays.length
    let sumCost = normalizedDays.reduce((s, d) => s + d.cost, 0)
    const recommendedBudgetNum = parseTripBudgetAmount(data.recommendedBudget)
    if (
      Number.isFinite(recommendedBudgetNum) &&
      recommendedBudgetNum > 0 &&
      (sumCost <= 0 || (data.feasible === false && sumCost < recommendedBudgetNum * 0.85))
    ) {
      if (sumCost <= 0) {
        const perDay = Math.round(recommendedBudgetNum / realDaysCount)
        normalizedDays.forEach((d, idx) => {
          d.cost =
            idx === realDaysCount - 1
              ? Math.max(0, recommendedBudgetNum - perDay * (realDaysCount - 1))
              : perDay
        })
      } else {
        const ratio = recommendedBudgetNum / sumCost
        normalizedDays.forEach(d => {
          d.cost = Math.max(500, Math.round(d.cost * ratio))
        })
      }
      sumCost = normalizedDays.reduce((s, d) => s + d.cost, 0)
    } else if (sumCost > 0 && Number.isFinite(recommendedBudgetNum) && Math.abs(recommendedBudgetNum - sumCost) > 0) {
      // Keep recommendedBudget consistent with itemized day costs
      data.recommendedBudget = sumCost
    }

    const aiNotice = String(data.mismatchNotice || '').trim()
    const mismatchReasons: string[] = []
    if (aiNotice) {
      mismatchReasons.push(aiNotice)
    }

    if (realDaysCount !== requestedDays && !aiNotice.toLowerCase().includes(`${realDaysCount} day`)) {
      mismatchReasons.push(
        `You requested ${requestedDays} day${requestedDays > 1 ? 's' : ''}, but a realistic ${form.mode} journey across ${effectiveDestination} requires ${realDaysCount} day${realDaysCount > 1 ? 's' : ''}. Built with ${realDaysCount} real days.`
      )
    }

    if (totalBudget > 0 && sumCost > totalBudget * 1.15) {
      if (!aiNotice.includes(sumCost.toLocaleString('en-IN')) && !aiNotice.includes(String(sumCost))) {
        mismatchReasons.push(
          `Your ₹${totalBudget.toLocaleString('en-IN')} budget does not cover realistic ${form.mode}, stay, and food costs for ${form.travelers} traveler(s). Built using real estimated budget of ₹${sumCost.toLocaleString('en-IN')}.`
        )
      }
    } else if (totalBudget > 0 && sumCost > 0 && sumCost < totalBudget * 0.25) {
      if (!aiNotice) {
        mismatchReasons.push(
          `Realistic trip cost is ~₹${sumCost.toLocaleString('en-IN')} for ${realDaysCount} day(s), much lower than your ₹${totalBudget.toLocaleString('en-IN')} budget. Built using real trip costs.`
        )
      }
    }

    const isFeasible = data.feasible !== false && mismatchReasons.length === 0
    const rawSumDist = normalizedDays.reduce((s, d) => s + d.distanceKm, 0)
    const allStops: TripStop[] = normalizedDays.flatMap(d => d.stops || [])
    const verifiedTotalDist = getAccurateTripDistanceKm({
      origin: originCity,
      destination: effectiveDestination,
      destinations: form.tripScope === 'multi' ? validWaypoints.map(w => w.name.trim()) : undefined,
      waypoints: form.tripScope === 'multi' ? activeWaypointsPayload : undefined,
      returnToOrigin: form.roundTrip,
      mode: form.mode,
      routeSummary: String(data.routeSummary || fallbackRouteSummary).trim(),
      days: normalizedDays,
      stops: allStops,
      totalDistanceKm: rawSumDist,
    })

    return {
      ...data,
      feasible: isFeasible,
      mismatchNotice: aiNotice,
      mismatchReasons,
      requestedDays,
      requestedBudget: totalBudget,
      routeSummary: String(data.routeSummary || fallbackRouteSummary).trim(),
      permitsRequired: String(data.permitsRequired || activeGuideBrief?.permitsAndDocs || '').trim() || undefined,
      bestTimeTip: String(data.bestTimeTip || activeGuideBrief?.bestMonths || '').trim() || undefined,
      localGuideTips: Array.isArray(data.localGuideTips) && data.localGuideTips.length > 0
        ? data.localGuideTips.map((t: any) => String(t || '').trim()).filter(Boolean)
        : activeGuideBrief?.beginnerTips || undefined,
      localFoodsToTry: Array.isArray(data.localFoodsToTry) && data.localFoodsToTry.length > 0
        ? data.localFoodsToTry.map((f: any) => String(f || '').trim()).filter(Boolean)
        : activeGuideBrief?.localFoods || undefined,
      days: normalizedDays,
      stops: allStops,
      totalCost: sumCost,
      totalDistanceKm: verifiedTotalDist,
      daysCount: realDaysCount,
      origin: originCity,
      destination: effectiveDestination,
      destinations: form.tripScope === 'multi' ? validWaypoints.map(w => w.name.trim()) : [effectiveDestination],
      waypoints: activeWaypointsPayload,
      tripScope: form.tripScope,
      returnToOrigin: form.roundTrip,
      mode: form.mode,
      budgetType: form.budgetType,
      totalBudget: sumCost || totalBudget,
      travelers: form.travelers,
      destinationCountry: data.destinationCountry ? String(data.destinationCountry).trim() : undefined,
      destinationCountryCode: data.destinationCountryCode ? String(data.destinationCountryCode).trim().toUpperCase() : undefined,
      destinationFlag: data.destinationFlag ? String(data.destinationFlag).trim() : undefined,
    }
  }

  const generate = async () => {
    const effectiveDays = daysCount || 1
    setLoading(true)
    setErrorMsg(null) // clear old box

    const ownPlanNote =
      form.hasOwn === 'yes' && form.ownItinerary.trim()
        ? `\nUSER OWN OUTLINE (check if it fits ${effectiveDays} days, ${form.mode}, and ₹${totalBudget}; warn if not): ${form.ownItinerary}`
        : ''

    const firstStopName =
      form.tripScope === 'multi' && validWaypoints[0]
        ? validWaypoints[0].name.trim()
        : effectiveDestination

    const exampleRoute =
      form.mode === 'Flight'
        ? `${originCity} Airport → ${firstStopName} Airport → City Center`
        : form.mode === 'Train'
          ? `${originCity} Railway Station → ${firstStopName} Junction`
          : form.mode === 'Bus'
            ? `${originCity} Bus Stand → ${firstStopName} Bus Terminal`
            : `${originCity} → Highway → ${firstStopName}`

    const stopsSection =
      form.tripScope === 'multi'
        ? `TRIP SCOPE: MULTI-STOP CIRCUIT (${validWaypoints.length} ordered stops, ${form.roundTrip ? `returning to ${originCity}` : 'one-way ending at final stop'})
ORDERED STOPS:
${validWaypoints
  .map((w, idx) => {
    const roleLabel = w.stopType === 'sightseeing' ? 'Sightseeing / En-route Stop' : 'Main Destination Stay'
    const dayHint = w.stayDays ? `, user prefers ~${w.stayDays} day(s)` : ''
    return `  ${idx + 1}. ${w.name.trim()} [${roleLabel}${dayHint}]`
  })
  .join('\n')}${form.roundTrip ? `\n  ${validWaypoints.length + 1}. Return to ${originCity} [Trip End]` : ''}`
        : `TRIP SCOPE: SINGLE DESTINATION (${form.roundTrip ? `round trip returning to ${originCity}` : 'one-way'})
DESTINATION: ${effectiveDestination}`

    const detailGuide =
      effectiveDays === 1
        ? 'ONE-DAY HOUR-BY-HOUR GUIDE: Split this 1-day trip into 7–10 chronological blocks in days[0].hourlySchedule from early departure through evening return, giving each block exact time, endTime, title, location, checkpoint ("Departure"|"Transit"|"Sightseeing"|"Meal Break"|"Rest & Buffer"|"Return"), step-by-step guidance (transport boarding, water/ticket/gear reminders, descent cutoff), and optional costInr.'
        : effectiveDays >= 10
          ? 'Provide 2–3 concise activities/day, 1 practical tip/day, and 1–2 stops/day with accurate lat/lng.'
          : 'Provide 3–4 specific activities/day, 1 practical insider tip/day, and 2 stops/day with accurate lat/lng.'

    const beginnerContextNote =
      form.experienceLevel === 'beginner'
        ? '\nTRAVELER EXPERIENCE: FIRST-TIME VISITOR / BEGINNER — Guide like a friendly local expert: clearly highlight en-route acclimatization halts, required permits, scenic highway passes, safe driving/transit windows, and local specialties in each day tip and localGuideTips.'
        : '\nTRAVELER EXPERIENCE: EXPERIENCED TRAVELER — Keep pacing efficient and highlight authentic spots.'

    const prompt = `Build a realistic, strictly feasible structured trip itinerary:
ORIGIN: ${originCity}
${stopsSection}
DATES: ${form.startDate} to ${form.endDate} (REQUESTED DAYS: ${effectiveDays})
TRAVEL MODE: ${form.mode} — ${MODE_RULES[form.mode] || `Mode: ${form.mode}`}
BUDGET: ₹${totalBudget} total INR for ${form.travelers} traveler(s) (${form.budgetType || 'group'} input)
INTERESTS: ${form.interests}${beginnerContextNote}${ownPlanNote}

REQUIREMENTS:
1. ORDERED CIRCUIT & GEOGRAPHIC COHERENCE: Visit EVERY listed stop in order (including en-route Sightseeing Stops and Main Destination stays) without skipping any stop. Group sightseeing within one realistic geographic zone per day with accurate coordinates in stops.
2. FEASIBILITY & HONESTY: Check real transit distances across every leg, driving/train/flight/bus hours, border crossings if crossing countries (e.g. India–Nepal), stay costs, and meals. If requested days (${effectiveDays}) or ₹${totalBudget} budget cannot cover the entire route realistically, set feasible=false, state the exact gap in mismatchNotice, set recommendedDays and recommendedBudget to realistic values, and build real days & real costs for the full route.
3. EXACT ARITHMETIC: recommendedDays must equal days.length, and recommendedBudget must equal the exact sum of days[].cost.
4. SEQUENCE & DETAIL: Day 1 starts from ${originCity} (${exampleRoute}), visits each stop in sequence, and ${form.roundTrip ? `finishes by returning cleanly to ${originCity}` : `concludes at ${validWaypoints[validWaypoints.length - 1]?.name || effectiveDestination}`}. ${detailGuide}`

    const tripMeta = {
      origin: originCity,
      destination: effectiveDestination,
      waypoints: activeWaypointsPayload,
      roundTrip: form.roundTrip,
      tripScope: form.tripScope,
      mode: form.mode,
      days: effectiveDays,
      travelers: Math.max(1, parseInt(form.travelers || '2', 10) || 2),
      budget: totalBudget,
      experienceLevel: form.experienceLevel,
    }

    try {
      const raw = await askTravelAI([{ role: 'user', parts: [{ text: prompt }] }], 'itinerary', undefined, tripMeta)
      let parsed: any
      try {
        parsed = parseItinerary(raw)
        if (!Array.isArray(parsed?.days) || parsed.days.length === 0) {
          throw new Error('REPAIR_NEEDED')
        }
        try {
          validateMode(JSON.stringify(parsed))
        } catch {
          // Non-fatal mode notice check
        }
      } catch (parseErr: any) {
        if (parseErr?.message && parseErr.message !== 'REPAIR_NEEDED') {
          throw parseErr
        }
        const retryPrompt = `Return ONLY valid JSON matching the itinerary schema for ${effectiveDays}-day ${form.mode} trip from ${originCity} covering ${effectiveDestination} (budget ₹${totalBudget}). Include feasible, mismatchNotice, recommendedDays, recommendedBudget, routeSummary, days. Fix:\n${String(raw).slice(0, 2000)}`
        const fixed = await askTravelAI([{ role: 'user', parts: [{ text: retryPrompt }] }], 'itinerary', undefined, tripMeta)
        parsed = parseItinerary(fixed)
      }

      setResult(finalizeTrip(parsed)) // Show result + Done button, DO NOT auto-close
    } catch (err: any) {
      const rawMsg = String(err?.message || '').trim()
      const looksBrokenJson =
        !rawMsg ||
        rawMsg === 'REPAIR_NEEDED' ||
        /unexpected token|not valid json|<!doctype|<html/i.test(rawMsg)
      setErrorMsg(
        !looksBrokenJson
          ? rawMsg
          : 'Could not verify or build this itinerary right now. Please check your trip details and tap Create Itinerary again.'
      )
    }
    setLoading(false)
  }

  const handleExportPDF = () => {
    if (!result) return
    const effectiveDays = result.days.length
    const dayLabel = effectiveDays === 1 ? '1 Day' : `${effectiveDays} Days`
    const titleLabel =
      form.tripScope === 'multi'
        ? `${routeChainNodes.slice(0, -1).join(' → ')} • ${dayLabel}`
        : `${effectiveDestination} • ${dayLabel} Itinerary`
    exportTripToPDF({
      destination: effectiveDestination,
      title: titleLabel,
      duration: `${dayLabel} (${form.mode})`,
      totalBudget: `₹${result.totalCost.toLocaleString('en-IN')}`,
      totalDistance: `${result.totalDistanceKm} km`,
      status: 'Planned',
      days: result.days.map(d => ({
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
        food: d.tip
      }))
    })
    showToastMsg('PDF Itinerary Exported! 📄')
  }

  const handleDoneAndSave = () => {
    if (!result) return
    const effectiveDays = result.days.length
    const travelersCount = Math.max(1, parseInt(form.travelers || '1', 10))
    const realTotalCost = result.totalCost || totalBudget
    const perPersonAmount = Math.round(realTotalCost / travelersCount)

    const destKey = effectiveDestination.toLowerCase()
    const regKeys = Object.keys(TRIP_REGISTRY).filter(k => destKey.includes(k) || (k === 'swiss' && destKey.includes('switzerland')))
    const regMetas = regKeys.map(k => getTripMeta(k)).filter(Boolean)
    const primaryMeta = regMetas[0] || null
    const aiCountry = result.destinationCountry?.trim()
    const aiCountryCode = result.destinationCountryCode?.trim().toUpperCase()
    const codeToFlag = (cc?: string) =>
      cc && /^[A-Z]{2}$/.test(cc)
        ? String.fromCodePoint(...cc.split('').map(c => 127397 + c.charCodeAt(0)))
        : ''
    const hasNepal = /\b(nepal|kathmandu|pokhara|lumbini|janakpur)\b/i.test(destKey)
    const hasIndia = /\b(pune|india|puri|jagannath|kolkata|darjeeling|ram mandir|ayodhya|varanasi|goa|manali|delhi|mumbai)\b/i.test(`${originCity} ${destKey}`)
    const isIndiaDest = Boolean(
      (aiCountryCode && aiCountryCode === 'IN') ||
      (aiCountry && /^india$/i.test(aiCountry)) ||
      (primaryMeta && !primaryMeta.isInternational) ||
      (/\b(india|goa|kerala|ladakh|manali|shimla|kedarnath|rishikesh|jaipur|udaipur|varanasi|puri|ayodhya|darjeeling|munnar|ooty|coorg|mumbai|delhi|pune|bengaluru|chennai|kolkata|hyderabad)\b/i.test(destKey) &&
        !(aiCountryCode && aiCountryCode !== 'IN'))
    )
    const hasIntlStop = Boolean(
      regMetas.some(m => m?.isInternational) ||
      (aiCountryCode && aiCountryCode !== 'IN') ||
      (aiCountry && !/^india$/i.test(aiCountry)) ||
      (!isIndiaDest && destKey.length > 0)
    )
    const resolvedCountry =
      hasNepal && hasIndia
        ? 'India & Nepal'
        : aiCountry || primaryMeta?.country || (hasIntlStop ? effectiveDestination.split(',')[0].trim() : 'India')
    const resolvedFlag =
      hasNepal && hasIndia
        ? '🇮🇳🇳🇵'
        : result.destinationFlag || codeToFlag(aiCountryCode) || primaryMeta?.flag || (hasIntlStop ? '🌍' : '🇮🇳')

    const tripId = Date.now()
    const isMultiStop = form.tripScope === 'multi' && validWaypoints.length >= 2
    const dayLabel = effectiveDays === 1 ? '1 Day' : `${effectiveDays} Days`
    const tripPayload: any = {
      id: tripId,
      name: effectiveDestination,
      origin: originCity,
      destination: effectiveDestination,
      destinations: isMultiStop ? validWaypoints.map(w => w.name.trim()) : [effectiveDestination],
      waypoints: activeWaypointsPayload,
      tripScope: form.tripScope,
      returnToOrigin: form.roundTrip,
      country: resolvedCountry,
      stateOrRegion: isMultiStop ? validWaypoints.map(w => w.name.trim()).join(', ') : primaryMeta?.stateOrRegion || effectiveDestination,
      flag: resolvedFlag,
      isInternational: hasIntlStop,
      localCurrency: primaryMeta?.localCurrency || (hasIntlStop ? 'USD' : 'INR'),
      localCurrencySymbol: primaryMeta?.localCurrencySymbol || (hasIntlStop ? '$' : '₹'),
      coverImage: primaryMeta?.coverImage,
      routeSummary: result.routeSummary,
      title: `${originCity} → ${effectiveDestination}${form.roundTrip ? ` → ${originCity}` : ''} • ${dayLabel}`,
      startDate: form.startDate,
      endDate: form.endDate,
      mode: form.mode,
      budgetType: form.budgetType,
      budgetPerPerson: perPersonAmount,
      totalBudget: realTotalCost,
      totalCost: realTotalCost,
      totalDistance: `${result.totalDistanceKm} km`,
      totalDistanceKm: result.totalDistanceKm,
      daysCount: effectiveDays,
      duration: dayLabel,
      travelers: form.travelers,
      experienceLevel: form.experienceLevel,
      permitsRequired: result.permitsRequired,
      bestTimeTip: result.bestTimeTip,
      localGuideTips: result.localGuideTips,
      localFoodsToTry: result.localFoodsToTry,
      itinerary: result.days,
      stops: result.stops || [],
      days: result.days.map(d => ({
        day: d.day,
        title: d.title,
        cost: `₹${d.cost.toLocaleString('en-IN')}`,
        route: d.route,
        distance: `${d.distanceKm} km`,
        distances: [`${d.route} (${d.distanceKm} km)`],
        main: d.activities,
        food: d.tip,
        ...(d.hourlySchedule && d.hourlySchedule.length > 0 ? { hourlySchedule: d.hourlySchedule } : {}),
        stops: d.stops || []
      })),
      completedDays: [],
      completedHours: [],
      expenses: [],
      status: 'ongoing',
      savedAt: new Date().toISOString()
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
      ).catch(() => {})
    }
    onStartJourney(tripPayload)
    onClose() // Closes ONLY after Done
  }

  // --- RESULT SCREEN INSIDE PLANNER ---
  if (result) {
    const effectiveDays = result.days.length
    const hasMismatch = Boolean(
      result.feasible === false ||
      (result.mismatchReasons && result.mismatchReasons.length > 0)
    )
    const perPersonEstimate = Math.round(
      (result.totalCost || 0) / Math.max(1, parseInt(form.travelers || '1', 10))
    )

    return (
      <div className="fixed inset-0 z-[200] bg-slate-50 dark:bg-slate-950 flex flex-col font-['Plus_Jakarta_Sans',sans-serif] text-slate-900 dark:text-slate-100">
        {toast && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[300] bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold px-4 py-2.5 rounded-full shadow-lg border border-white/10">
            {toast}
          </div>
        )}

        {/* Compact 56px Top Bar */}
        <header className="h-[56px] bg-white/90 dark:bg-slate-900/90 backdrop-blur-md flex items-center justify-between px-4 sm:px-6 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setResult(null)}
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors"
            aria-label="Back to planner"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="text-center min-w-0 px-2">
            <span className="text-base font-bold tracking-tight block truncate">Your Itinerary</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors"
            aria-label="Close planner"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-7 max-w-4xl mx-auto w-full space-y-6 pb-28">
          {/* Atmospheric Result Hero Banner */}
          <div className="relative rounded-3xl overflow-hidden bg-slate-900 shadow-sm min-h-[176px] sm:min-h-[208px] flex flex-col justify-end">
            {!bannerImgFailed ? (
              <img
                src={plannerBannerImg}
                alt="Winding scenic mountain highway at golden hour"
                referrerPolicy="no-referrer"
                onError={() => setBannerImgFailed(true)}
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-sky-950 to-slate-950" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/60 to-slate-950/20" />

            <div className="relative z-10 p-5 sm:p-7 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="min-w-0 max-w-2xl">
                <div className="text-xs font-medium text-sky-300 tracking-wide">
                  {form.experienceLevel === 'beginner' ? 'First-Timer Local Guide Plan' : 'Custom Expedition Route'}
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mt-1 text-balance leading-tight">
                  {form.tripScope === 'multi'
                    ? `${validWaypoints[validWaypoints.length - 1]?.name || effectiveDestination} Circuit`
                    : effectiveDestination}
                </h1>
                {result.routeSummary && (
                  <p className="text-xs sm:text-sm text-slate-200/90 mt-1.5 leading-relaxed">
                    {result.routeSummary}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300 mt-2.5 tabular-nums">
                  <span>{form.startDate} – {form.endDate}</span>
                  <span aria-hidden="true">·</span>
                  <span>{form.mode}</span>
                  <span aria-hidden="true">·</span>
                  <span>{form.travelers} {travelersCountNum === 1 ? 'traveler' : 'travelers'}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleExportPDF}
                className="min-h-[44px] px-4 bg-white/95 hover:bg-white text-slate-900 rounded-xl text-xs font-semibold cursor-pointer shrink-0 flex items-center justify-center gap-2 transition-colors whitespace-nowrap shadow-sm"
              >
                <FileDown className="w-4 h-4 text-sky-600" />
                <span>Export PDF</span>
              </button>
            </div>
          </div>

          {hasMismatch && (
            <div className="bg-amber-50/95 dark:bg-amber-950/35 border border-amber-200/90 dark:border-amber-800/60 rounded-2xl p-4 sm:p-5 space-y-2.5">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="font-semibold text-sm text-amber-950 dark:text-amber-200">
                    Adjusted for Realistic Route Pace &amp; Budget
                  </div>
                  {result.mismatchReasons?.map((reason, idx) => (
                    <p key={idx} className="text-xs text-amber-900/90 dark:text-amber-200/80 leading-relaxed">
                      {reason}
                    </p>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs tabular-nums border-t border-amber-200/60 dark:border-amber-800/40">
                <span className="text-amber-900/80 dark:text-amber-300">
                  Requested: {result.requestedDays}d · ₹{(result.requestedBudget || 0).toLocaleString('en-IN')}
                </span>
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  Built: {effectiveDays}d · ₹{result.totalCost.toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          )}

          {/* Unified Architectural KPI Bar (Single elevation, hairline dividers) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl grid grid-cols-3 divide-x divide-slate-100 dark:divide-slate-800">
            <div className="p-4 sm:p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Estimated Cost</div>
              <div className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                ₹{result.totalCost.toLocaleString('en-IN')}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                ₹{perPersonEstimate.toLocaleString('en-IN')} / person
              </div>
            </div>
            <div className="p-4 sm:p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Total Distance</div>
              <div className="text-lg sm:text-2xl font-bold text-sky-600 dark:text-sky-400 mt-1 tabular-nums">
                {result.totalDistanceKm.toLocaleString('en-IN')} km
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {form.mode} {form.roundTrip ? 'round trip' : 'one-way'}
              </div>
            </div>
            <div className="p-4 sm:p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Duration</div>
              <div className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                {effectiveDays} {effectiveDays === 1 ? 'Day' : 'Days'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {Math.max(0, effectiveDays - 1)} {Math.max(0, effectiveDays - 1) === 1 ? 'night' : 'nights'}
              </div>
            </div>
          </div>

          {/* Local Guide Essentials Block */}
          {(result.permitsRequired || result.bestTimeTip || (result.localGuideTips && result.localGuideTips.length > 0)) && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Compass className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Local Guide Essentials
                  </h2>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Know before you go
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-[13px]">
                {result.bestTimeTip && (
                  <div className="px-5 py-3.5 flex items-start gap-3">
                    <Calendar className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">Best Season</div>
                      <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">{result.bestTimeTip}</p>
                    </div>
                  </div>
                )}
                {result.permitsRequired && (
                  <div className="px-5 py-3.5 flex items-start gap-3">
                    <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">Permits &amp; Documents</div>
                      <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">{result.permitsRequired}</p>
                    </div>
                  </div>
                )}
                {result.localGuideTips && result.localGuideTips.length > 0 && (
                  <div className="px-5 py-3.5 flex items-start gap-3">
                    <Lightbulb className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-1.5">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">First-Timer Guidance</div>
                      <ul className="space-y-1.5 text-slate-600 dark:text-slate-400">
                        {result.localGuideTips.map((tip, i) => (
                          <li key={i} className="leading-relaxed flex items-start gap-2">
                            <span className="text-slate-400 mt-1.5 text-[6px]">●</span>
                            <span>{tip}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
                {result.localFoodsToTry && result.localFoodsToTry.length > 0 && (
                  <div className="px-5 py-3.5 flex items-start gap-3">
                    <Utensils className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">Local Dishes to Try</div>
                      <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                        {result.localFoodsToTry.join(' · ')}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Connected Vertical Timeline: Hour-by-Hour for 1-Day or Day-by-Day */}
          {(() => {
            const firstHourly = result.days[0]?.hourlySchedule || []
            const isOneDayPlan = effectiveDays === 1 && firstHourly.length > 0
            return (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1 pb-1 gap-2">
                  <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                    {isOneDayPlan ? 'Hour-by-Hour Journey Plan' : 'Day-by-Day Route Plan'}
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    {isOneDayPlan
                      ? `1-Day Guide · ${firstHourly.length} checkpoints`
                      : `${effectiveDays} scheduled days`}
                  </span>
                </div>

                {isOneDayPlan ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-5">
                    <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-100 dark:border-slate-800">
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white leading-snug">
                          {result.days[0].title}
                        </h3>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                          {result.days[0].route} · {result.days[0].distanceKm} km
                        </div>
                        <p className="text-xs text-sky-700 dark:text-sky-400 mt-1.5 font-medium">
                          Save to Ongoing Journey to unlock live step-by-step hourly check-offs along your trip.
                        </p>
                      </div>
                      <span className="text-sm font-bold text-slate-900 dark:text-white shrink-0 tabular-nums">
                        ₹{result.days[0].cost.toLocaleString('en-IN')}
                      </span>
                    </div>

                    <div className="relative space-y-4">
                      {firstHourly.map((slot, sIdx) => (
                        <div key={`${slot.time}-${sIdx}`} className="relative flex gap-3 sm:gap-4">
                          <div className="flex flex-col items-center shrink-0 w-[68px] sm:w-[78px] pt-0.5">
                            <span className="text-[11px] font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-tight text-center">
                              {slot.time}
                            </span>
                            {slot.endTime && (
                              <span className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums leading-tight">
                                {slot.endTime}
                              </span>
                            )}
                            {sIdx < firstHourly.length - 1 && (
                              <div className="w-px flex-1 bg-slate-200 dark:bg-slate-800 mt-2 min-h-[20px]" />
                            )}
                          </div>

                          <div className="flex-1 min-w-0 pb-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                {(slot.checkpoint || slot.location) && (
                                  <div className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                                    {[slot.checkpoint, slot.location].filter(Boolean).join(' · ')}
                                  </div>
                                )}
                                <div className="text-sm font-bold text-slate-900 dark:text-white leading-snug mt-0.5">
                                  {slot.title}
                                </div>
                              </div>
                              {typeof slot.costInr === 'number' && slot.costInr > 0 && (
                                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
                                  ₹{slot.costInr.toLocaleString('en-IN')}
                                </span>
                              )}
                            </div>
                            <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                              {slot.guidance}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>

                    {result.days[0].tip && (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
                        <Lightbulb className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{result.days[0].tip}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="relative space-y-4">
                    {result.days.map((d, idx) => (
                      <div key={d.day} className="relative flex gap-3.5 sm:gap-4">
                        {/* Vertical rail + Day Marker */}
                        <div className="flex flex-col items-center shrink-0">
                          <div className="w-8 h-8 rounded-full bg-slate-900 dark:bg-sky-500 text-white text-xs font-bold flex items-center justify-center tabular-nums shadow-xs z-10">
                            {d.day}
                          </div>
                          {idx < result.days.length - 1 && (
                            <div className="w-px flex-1 bg-slate-200 dark:bg-slate-800 my-1.5" />
                          )}
                        </div>

                        {/* Day Surface */}
                        <div className="flex-1 min-w-0 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white leading-snug">
                                {d.title}
                              </h3>
                              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                                {d.route} · {d.distanceKm} km
                              </div>
                            </div>
                            <span className="text-sm font-bold text-slate-900 dark:text-white shrink-0 tabular-nums">
                              ₹{d.cost.toLocaleString('en-IN')}
                            </span>
                          </div>

                          {d.activities.length > 0 && (
                            <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300 pt-1">
                              {d.activities.map((a, i) => (
                                <li key={i} className="leading-relaxed flex items-start gap-2.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-sky-500/70 shrink-0 mt-2" />
                                  <span>{a}</span>
                                </li>
                              ))}
                            </ul>
                          )}

                          {d.tip && (
                            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
                              <Lightbulb className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                              <span className="leading-relaxed">{d.tip}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })()}

          {/* Invite TravelMate Buddies before or while saving */}
          <PlannerBuddyPicker
            selectedBuddies={selectedBuddies}
            onChange={setSelectedBuddies}
            compact
          />
        </div>

        {/* Sticky Footer within Mobile 15% Height Cap */}
        <div className="px-4 sm:px-6 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 shrink-0">
          <div className="max-w-4xl mx-auto flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setResult(null)}
              className="min-h-[46px] px-4 sm:w-40 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              Edit Details
            </button>
            <button
              type="button"
              onClick={handleDoneAndSave}
              className="flex-1 min-h-[46px] bg-slate-900 hover:bg-black dark:bg-sky-500 dark:hover:bg-sky-600 text-white rounded-xl font-semibold text-xs sm:text-sm cursor-pointer transition-all flex items-center justify-center gap-2 whitespace-nowrap active:scale-[0.99]"
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>Save to Ongoing Journey</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  const stepMetaLabel =
    step === 0
      ? 'Step 1 of 3 · Route'
      : step === 1
        ? 'Step 2 of 3 · Dates'
        : 'Step 3 of 3 · Budget'

  const loadingPhases = [
    `Checking real ${form.mode.toLowerCase()} distances & highway corridors...`,
    form.experienceLevel === 'beginner'
      ? 'Balancing altitude pacing, sightseeing & first-timer stops...'
      : 'Organizing daily stops & geographic zones...',
    'Finalizing permits, local food notes & itemized costs...'
  ]

  const hasGuideSidebar =
    step === 0 &&
    guideTargetPlace.trim().length >= 3 &&
    Boolean(activeGuideBrief || guideLoading)

  const starterDestinations = ['Leh Ladakh', 'Manali', 'Spiti Valley', 'Kashmir', 'Kerala', 'Goa']
  const quickDurationOptions = [1, 3, 5, 8, 12]
  const interestTags = ['Mountains', 'Culture', 'Local Food', 'Road Trips', 'Photography', 'Beaches', 'Spiritual']
  const currentInterestsLower = form.interests.toLowerCase()

  return (
    <div className="fixed inset-0 z-[200] bg-slate-50 dark:bg-slate-950 flex flex-col font-['Plus_Jakarta_Sans',sans-serif] text-slate-900 dark:text-slate-100">
      {/* Clean 3-Zone Header */}
      <header className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 shrink-0">
        <div className="h-[56px] max-w-5xl mx-auto w-full flex items-center justify-between px-3 sm:px-6">
          <button
            type="button"
            onClick={() => (step === 0 ? onClose() : setStep(step - 1))}
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="text-center min-w-0">
            <span className="text-base font-bold tracking-tight block">AI Trip Planner</span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block tabular-nums">
              {loading ? 'Generating itinerary' : stepMetaLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="h-[3px] bg-slate-100 dark:bg-slate-800 w-full">
          <div
            className="h-full bg-gradient-to-r from-sky-500 to-blue-600 transition-all duration-300"
            style={{ width: loading ? '100%' : `${((step + 1) / 3) * 100}%` }}
          />
        </div>
      </header>

      {!loading && (
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-7 max-w-5xl mx-auto w-full">
          {toast && (
            <div className="mb-4 bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold px-4 py-2.5 rounded-xl text-center shadow-md">
              {toast}
            </div>
          )}

          <div className={hasGuideSidebar ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start' : 'max-w-2xl mx-auto w-full'}>
            {/* PRIMARY COLUMN: Active Step Controls */}
            <div className={hasGuideSidebar ? 'lg:col-span-7 space-y-5' : 'space-y-5'}>
              {step === 0 && (
                <>
                  {/* Atmospheric Editorial Hero Banner */}
                  <div className="relative rounded-3xl overflow-hidden bg-slate-900 min-h-[152px] sm:min-h-[172px] flex flex-col justify-end shadow-xs">
                    {!bannerImgFailed ? (
                      <img
                        src={plannerBannerImg}
                        alt="Scenic Himalayan mountain highway pass at golden hour"
                        referrerPolicy="no-referrer"
                        onError={() => setBannerImgFailed(true)}
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : (
                      <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-sky-950 to-slate-950" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/55 to-slate-950/15" />

                    <div className="relative z-10 p-5 sm:p-6">
                      <div className="text-xs font-medium text-sky-300">
                        {originCity} → {effectiveDestination || 'Your next destination'}
                      </div>
                      <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mt-1 text-balance">
                        Craft your next journey
                      </h2>
                    </div>
                  </div>

                  {/* Traveler Experience Mode */}
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/75 dark:bg-slate-800 rounded-2xl">
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, experienceLevel: 'beginner' })}
                      className={`min-h-[44px] px-3 rounded-xl text-xs sm:text-[13px] font-semibold cursor-pointer transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${
                        form.experienceLevel === 'beginner'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <Compass className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                      <span>New Here · Local Guide</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, experienceLevel: 'experienced' })}
                      className={`min-h-[44px] px-3 rounded-xl text-xs sm:text-[13px] font-semibold cursor-pointer transition-all whitespace-nowrap ${
                        form.experienceLevel === 'experienced'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Experienced Traveler
                    </button>
                  </div>

                  {/* Route Composer Surface */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-4 sm:p-5 space-y-4">
                    {/* Segmented Scope Selector */}
                    <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, tripScope: 'single' })}
                        className={`min-h-[42px] px-3 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer transition-all whitespace-nowrap ${
                          form.tripScope === 'single'
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        One Place
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, tripScope: 'multi' })}
                        className={`min-h-[42px] px-3 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer transition-all whitespace-nowrap ${
                          form.tripScope === 'multi'
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        More Than One Place
                      </button>
                    </div>

                    {/* Origin + Swap + Destination */}
                    <div className="space-y-3">
                      <div className="flex items-end gap-2">
                        <div className="flex-1 min-w-0">
                          <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                            Starting City
                          </label>
                          <div className="relative">
                            <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              value={form.origin}
                              onChange={e => setForm({ ...form, origin: e.target.value })}
                              placeholder="e.g. Pune"
                              className="w-full min-h-[46px] bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-3 text-sm font-medium outline-none focus:border-sky-500 focus:bg-white dark:focus:bg-slate-900 transition-colors"
                            />
                          </div>
                        </div>

                        {form.tripScope === 'single' && (
                          <button
                            type="button"
                            onClick={swapOriginDestination}
                            disabled={!form.destination.trim()}
                            title="Swap starting city and destination"
                            aria-label="Swap starting city and destination"
                            className="min-w-[46px] min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer disabled:opacity-40 transition-colors shrink-0"
                          >
                            <ArrowLeftRight className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {form.tripScope === 'single' && (
                        <div className="space-y-3">
                          <div>
                            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                              Destination
                            </label>
                            <div className="relative">
                              <Navigation className="w-4 h-4 text-sky-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                value={form.destination}
                                onChange={e => setForm({ ...form, destination: e.target.value })}
                                placeholder="e.g. Leh Ladakh, Manali, or Puri"
                                className="w-full min-h-[46px] bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-9 text-sm font-medium outline-none focus:border-sky-500 focus:bg-white dark:focus:bg-slate-900 transition-colors"
                                autoFocus
                              />
                              {form.destination && (
                                <button
                                  type="button"
                                  onClick={() => setForm({ ...form, destination: '' })}
                                  className="w-8 h-8 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-400 flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                                  aria-label="Clear destination"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>

                            {/* Quick Starter Inspiration Buttons */}
                            <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                              {starterDestinations.map(place => {
                                const isSel = form.destination.trim().toLowerCase() === place.toLowerCase()
                                return (
                                  <button
                                    key={place}
                                    type="button"
                                    onClick={() => setForm({ ...form, destination: place })}
                                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                                      isSel
                                        ? 'bg-slate-900 dark:bg-sky-500 text-white'
                                        : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    {place}
                                  </button>
                                )
                              })}
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                              Return to {originCity}
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={form.roundTrip}
                              onClick={() => setForm({ ...form, roundTrip: !form.roundTrip })}
                              className={`w-11 h-6 rounded-full relative transition-colors cursor-pointer ${
                                form.roundTrip ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'
                              }`}
                            >
                              <span
                                className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow-xs transition-transform ${
                                  form.roundTrip ? 'right-0.5' : 'left-0.5'
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                      )}

                      {form.tripScope === 'multi' && (
                        <div className="space-y-3 pt-1">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                              Stops in Order
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowRouteHelper(prev => !prev)}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:text-sky-700 cursor-pointer whitespace-nowrap"
                            >
                              <Route className="w-3.5 h-3.5" />
                              <span>{showRouteHelper ? 'Close paste' : 'Paste route'}</span>
                            </button>
                          </div>

                          {showRouteHelper && (
                            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3 space-y-2">
                              <textarea
                                value={quickRouteInput}
                                onChange={e => setQuickRouteInput(e.target.value)}
                                placeholder="Visit Udaipur then Manali via sightseeing Jispa to Leh Ladakh and return via Srinagar to Pune"
                                className="w-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg p-2.5 text-xs h-16 outline-none focus:border-sky-500"
                              />
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  onClick={applyNaturalRouteText}
                                  className="min-h-[36px] px-4 rounded-lg bg-sky-500 hover:bg-sky-600 text-white text-xs font-semibold cursor-pointer"
                                >
                                  Apply Route
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden">
                            {form.waypoints.map((wp, idx) => (
                              <div
                                key={wp.id}
                                className="p-3 bg-slate-50/50 dark:bg-slate-800/30 space-y-2.5"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="w-6 h-6 rounded-full bg-slate-900 dark:bg-sky-500 text-white text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                                    {idx + 1}
                                  </span>
                                  <input
                                    value={wp.name}
                                    onChange={e => updateWaypoint(wp.id, { name: e.target.value })}
                                    placeholder={idx === 0 ? 'e.g. Manali or Leh Ladakh' : 'Next place or stop'}
                                    className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-sky-500 min-w-0"
                                  />
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => moveWaypoint(idx, -1)}
                                      disabled={idx === 0}
                                      className="w-8 h-8 rounded-lg hover:bg-white dark:hover:bg-slate-700 text-slate-500 flex items-center justify-center disabled:opacity-25 cursor-pointer transition-colors"
                                      aria-label="Move stop up"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => moveWaypoint(idx, 1)}
                                      disabled={idx === form.waypoints.length - 1}
                                      className="w-8 h-8 rounded-lg hover:bg-white dark:hover:bg-slate-700 text-slate-500 flex items-center justify-center disabled:opacity-25 cursor-pointer transition-colors"
                                      aria-label="Move stop down"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => removeWaypoint(wp.id)}
                                      className="w-8 h-8 rounded-lg hover:bg-white dark:hover:bg-slate-700 text-slate-400 hover:text-red-500 flex items-center justify-center cursor-pointer transition-colors"
                                      aria-label="Remove stop"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between gap-2 pl-8">
                                  <div className="inline-flex p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
                                    <button
                                      type="button"
                                      onClick={() => updateWaypoint(wp.id, { stopType: 'destination' })}
                                      className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-all whitespace-nowrap ${
                                        wp.stopType === 'destination'
                                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                                          : 'text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      Main
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => updateWaypoint(wp.id, { stopType: 'sightseeing' })}
                                      className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-all whitespace-nowrap ${
                                        wp.stopType === 'sightseeing'
                                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                                          : 'text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      Sightseeing
                                    </button>
                                  </div>

                                  <select
                                    value={wp.stayDays ?? ''}
                                    onChange={e =>
                                      updateWaypoint(wp.id, {
                                        stayDays: e.target.value ? Number(e.target.value) : undefined
                                      })
                                    }
                                    className="border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 outline-none"
                                  >
                                    <option value="">Auto</option>
                                    <option value="1">1 day</option>
                                    <option value="2">2 days</option>
                                    <option value="3">3 days</option>
                                    <option value="4">4 days</option>
                                    <option value="5">5 days</option>
                                  </select>
                                </div>
                              </div>
                            ))}
                          </div>

                          <button
                            type="button"
                            onClick={() => addWaypoint('', 'destination')}
                            className="w-full min-h-[44px] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Add Place</span>
                          </button>

                          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                              Return to {originCity}
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={form.roundTrip}
                              onClick={() => setForm({ ...form, roundTrip: !form.roundTrip })}
                              className={`w-11 h-6 rounded-full relative transition-colors cursor-pointer ${
                                form.roundTrip ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'
                              }`}
                            >
                              <span
                                className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow-xs transition-transform ${
                                  form.roundTrip ? 'right-0.5' : 'left-0.5'
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Travel Mode */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2 px-1">
                      Travel Mode
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {[
                        { id: 'Car', desc: 'Highway & passes', Icon: Car },
                        { id: 'Train', desc: 'Scenic rail', Icon: TrainFront },
                        { id: 'Flight', desc: 'Fastest air', Icon: Plane },
                        { id: 'Bus', desc: 'Overland coach', Icon: Bus }
                      ].map(({ id, desc, Icon }) => {
                        const active = form.mode === id
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setForm({ ...form, mode: id })}
                            className={`min-h-[64px] p-3 border rounded-2xl flex sm:flex-col items-center sm:items-start justify-start sm:justify-between gap-2.5 sm:gap-1.5 text-left cursor-pointer transition-all ${
                              active
                                ? 'bg-slate-900 dark:bg-sky-500 text-white border-slate-900 dark:border-sky-500 shadow-xs'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200/90 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-sky-600 dark:text-sky-400'}`} />
                            <div className="min-w-0">
                              <div className="text-xs font-bold leading-tight whitespace-nowrap">{id}</div>
                              <div className={`text-[11px] leading-tight mt-0.5 whitespace-nowrap ${active ? 'text-slate-300 dark:text-sky-50' : 'text-slate-400 dark:text-slate-500'}`}>
                                {desc}
                              </div>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Planning Style */}
                  <div className="space-y-2.5">
                    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">
                      Planning Style
                    </label>
                    <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/75 dark:bg-slate-800 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, hasOwn: 'no' })}
                        className={`min-h-[42px] rounded-lg text-xs font-semibold cursor-pointer transition-all whitespace-nowrap ${
                          form.hasOwn === 'no'
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Generate with AI
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, hasOwn: 'yes' })}
                        className={`min-h-[42px] rounded-lg text-xs font-semibold cursor-pointer transition-all whitespace-nowrap ${
                          form.hasOwn === 'yes'
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Use my outline
                      </button>
                    </div>
                    {form.hasOwn === 'yes' && (
                      <textarea
                        value={form.ownItinerary}
                        onChange={e => setForm({ ...form, ownItinerary: e.target.value })}
                        placeholder="Paste your rough stops or day-wise ideas here..."
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 h-24 text-sm outline-none focus:border-sky-500"
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={
                      !form.origin.trim() ||
                      (form.tripScope === 'single' ? !form.destination.trim() : validWaypoints.length < 2) ||
                      (form.hasOwn === 'yes' && !form.ownItinerary.trim())
                    }
                    onClick={() => setStep(1)}
                    className="w-full min-h-[50px] bg-slate-900 hover:bg-black dark:bg-sky-500 dark:hover:bg-sky-600 disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-600 text-white rounded-2xl font-semibold text-sm cursor-pointer transition-all flex items-center justify-center gap-2 active:scale-[0.99]"
                  >
                    <span>Continue to Dates</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                </>
              )}

              {step === 1 && (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                      When is your journey?
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                      Pick your travel dates or tap a quick trip duration below.
                    </p>
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-4 sm:p-6 space-y-5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                          Start Date
                        </label>
                        <input
                          type="date"
                          value={form.startDate}
                          onChange={e => setForm({ ...form, startDate: e.target.value })}
                          className="w-full min-h-[48px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 text-sm font-medium outline-none focus:border-sky-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                          End Date
                        </label>
                        <input
                          type="date"
                          value={form.endDate}
                          min={form.startDate || undefined}
                          onChange={e => setForm({ ...form, endDate: e.target.value })}
                          className="w-full min-h-[48px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 text-sm font-medium outline-none focus:border-sky-500"
                        />
                      </div>
                    </div>

                    {/* Quick Duration Presets */}
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Quick Duration Presets
                      </div>
                      <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                        {quickDurationOptions.map(d => {
                          const isSelected = daysCount === d
                          return (
                            <button
                              key={d}
                              type="button"
                              onClick={() => applyDurationPreset(d)}
                              className={`min-h-[44px] px-1 rounded-xl text-xs font-semibold cursor-pointer transition-colors tabular-nums whitespace-nowrap ${
                                isSelected
                                  ? 'bg-slate-900 dark:bg-sky-500 text-white'
                                  : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {d === 1 ? '1 Day' : `${d} Days`}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    {/* Journey Span Readout */}
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Clock className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span className={`text-sm font-semibold tabular-nums ${dateOrderInvalid ? 'text-red-500' : 'text-slate-900 dark:text-white'}`}>
                          {dateOrderInvalid
                            ? 'End date must be after start date'
                            : daysCount === 1
                              ? '1 Day · Hour-by-hour guided plan'
                              : daysCount > 0
                                ? `${daysCount} Days · ${daysCount - 1} ${daysCount - 1 === 1 ? 'Night' : 'Nights'}`
                                : 'Select start and end dates'}
                        </span>
                      </div>
                      {activeGuideBrief && (
                        <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                          Suggested: {activeGuideBrief.idealDaysRange}
                        </span>
                      )}
                    </div>
                  </div>

                  {activeGuideBrief?.bestMonths && (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex items-start gap-3 text-xs">
                      <Calendar className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">Best Season Guidance</div>
                        <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                          {activeGuideBrief.bestMonths}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setStep(0)}
                      className="min-h-[50px] px-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={daysCount === 0}
                      onClick={() => setStep(2)}
                      className="flex-1 min-h-[50px] bg-slate-900 hover:bg-black dark:bg-sky-500 dark:hover:bg-sky-600 disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-600 text-white rounded-2xl font-semibold text-sm cursor-pointer transition-all flex items-center justify-center gap-2"
                    >
                      <span>Continue to Budget</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-5">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                      Travelers &amp; Budget
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                      Fine-tune your group size, realistic spending limit, and trip style.
                    </p>
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-4 sm:p-6 space-y-5">
                    {/* Travelers Stepper */}
                    <div className="space-y-2.5">
                      <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Travelers
                      </label>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => adjustTravelers(-1)}
                          aria-label="Decrease travelers"
                          className="min-w-[46px] min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          value={form.travelers}
                          onChange={e => setForm({ ...form, travelers: e.target.value })}
                          placeholder="2"
                          className="flex-1 min-h-[46px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 text-center text-base font-bold outline-none focus:border-sky-500 tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => adjustTravelers(1)}
                          aria-label="Increase travelers"
                          className="min-w-[46px] min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {[
                          { label: 'Solo', n: '1' },
                          { label: 'Couple', n: '2' },
                          { label: '4 Friends', n: '4' },
                          { label: 'Group (6)', n: '6' }
                        ].map(item => (
                          <button
                            key={item.n}
                            type="button"
                            onClick={() => setForm({ ...form, travelers: item.n })}
                            className={`min-h-[36px] rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                              form.travelers === item.n
                                ? 'bg-slate-900 dark:bg-sky-500 text-white'
                                : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Budget Scope */}
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Budget Scope
                      </label>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, budgetType: 'individual' })}
                          className={`min-h-[48px] px-4 border rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold cursor-pointer transition-all whitespace-nowrap ${
                            form.budgetType === 'individual'
                              ? 'border-slate-900 dark:border-sky-500 bg-slate-900 dark:bg-sky-500 text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <User className="w-4 h-4 shrink-0" />
                          <span>Per Person</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, budgetType: 'group' })}
                          className={`min-h-[48px] px-4 border rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold cursor-pointer transition-all whitespace-nowrap ${
                            form.budgetType === 'group'
                              ? 'border-slate-900 dark:border-sky-500 bg-slate-900 dark:bg-sky-500 text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <Users className="w-4 h-4 shrink-0" />
                          <span>Total Group</span>
                        </button>
                      </div>

                      {form.budgetType && (
                        <div className="space-y-2.5 pt-1">
                          <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                            {form.budgetType === 'individual' ? 'Amount per Person (₹)' : 'Total Group Budget (₹)'}
                          </label>
                          <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400 pointer-events-none">
                              ₹
                            </span>
                            <input
                              type="number"
                              value={form.budget}
                              onChange={e => setForm({ ...form, budget: e.target.value })}
                              placeholder={form.budgetType === 'individual' ? '30000' : '60000'}
                              className="w-full min-h-[48px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-8 pr-4 text-base font-bold outline-none focus:border-sky-500 tabular-nums"
                            />
                          </div>

                          <div className="grid grid-cols-3 gap-2">
                            {[
                              { label: 'Value', rate: 2500 },
                              { label: 'Balanced', rate: 4500 },
                              { label: 'Comfort', rate: 7500 }
                            ].map(tier => (
                              <button
                                key={tier.label}
                                type="button"
                                onClick={() => applyBudgetPreset(tier.rate)}
                                className="min-h-[38px] px-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer transition-colors whitespace-nowrap"
                              >
                                {tier.label}
                              </button>
                            ))}
                          </div>

                          {form.budget && (
                            <div className="text-xs text-slate-500 dark:text-slate-400 pt-0.5 tabular-nums">
                              Total ₹{totalBudget.toLocaleString('en-IN')} · ₹{Math.round(totalBudget / travelersCountNum).toLocaleString('en-IN')} / person
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Interactive Interests */}
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                      <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Trip Focus &amp; Interests
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {interestTags.map(tag => {
                          const selected = currentInterestsLower.includes(tag.toLowerCase())
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => toggleInterestTag(tag)}
                              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                                selected
                                  ? 'bg-slate-900 dark:bg-sky-500 text-white'
                                  : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {tag}
                            </button>
                          )
                        })}
                      </div>
                      <input
                        value={form.interests}
                        onChange={e => setForm({ ...form, interests: e.target.value })}
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 text-sm outline-none focus:border-sky-500"
                        placeholder="Culture, Food, Nature"
                      />
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-2xl p-3.5 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{errorMsg}</span>
                    </div>
                  )}

                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="min-h-[50px] px-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={!form.budgetType || !form.budget || !form.travelers || totalBudget <= 0}
                      onClick={generate}
                      className="flex-1 min-h-[50px] bg-slate-900 hover:bg-black dark:bg-sky-500 dark:hover:bg-sky-600 text-white rounded-2xl font-semibold text-sm disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-600 cursor-pointer transition-all flex items-center justify-center gap-2 active:scale-[0.99]"
                    >
                      <span>Create Itinerary</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT SECONDARY COLUMN: Local Guide Co-Pilot */}
            {hasGuideSidebar && (
              <aside className="lg:col-span-5 lg:sticky lg:top-6 space-y-5">
                {/* Compact Local Guide trigger when Experienced mode is active */}
                {form.experienceLevel === 'experienced' &&
                guideTargetPlace.trim().length >= 3 &&
                (activeGuideBrief || guideLoading) &&
                !showGuideInExperienced && (
                  <button
                    type="button"
                    onClick={() => setShowGuideInExperienced(true)}
                    className="w-full min-h-[48px] px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Compass className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                      <span className="truncate">Show local guide routes for {guideTargetPlace}</span>
                    </span>
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                )}

              {/* Local Guide Co-Pilot Panel */}
              {step === 0 &&
                guideTargetPlace.trim().length >= 3 &&
                (form.experienceLevel === 'beginner' || showGuideInExperienced) &&
                (activeGuideBrief || guideLoading) && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-3xl overflow-hidden">
                    <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
                          <Compass className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                            {activeGuideBrief ? activeGuideBrief.headline : `Finding local routes toward ${guideTargetPlace}...`}
                          </div>
                          {activeGuideBrief && (
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                              {activeGuideBrief.experienceSummary}
                            </div>
                          )}
                          {activeGuideBrief && (
                            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                              Ideal duration: {activeGuideBrief.idealDaysRange}
                            </div>
                          )}
                        </div>
                      </div>
                      {guideLoading && (
                        <div className="w-4 h-4 border-2 border-sky-500 border-t-transparent rounded-full animate-spin shrink-0 mt-1" />
                      )}
                    </div>

                    {activeGuideBrief && activeGuideBrief.recommendedCorridors.length > 0 && (
                      <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          Recommended Scenic Routes
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                          {activeGuideBrief.recommendedCorridors.map(corr => (
                            <div key={corr.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  {corr.label}
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                                  {corr.summary}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => applyCorridorPreset(corr)}
                                className="min-h-[40px] px-3 rounded-xl bg-slate-900 hover:bg-black dark:bg-sky-500 dark:hover:bg-sky-600 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                              >
                                Use Route
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {activeGuideBrief && activeGuideBrief.suggestedStops.length > 0 && (
                      <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                            Explore Along the Way &amp; Nearby
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                            Tap to add
                          </span>
                        </div>

                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                          {activeGuideBrief.suggestedStops.map(sug => {
                            const added = isGuideStopAdded(sug.name)
                            const roleLabel =
                              sug.role === 'nearby_region'
                                ? 'Corridor Region'
                                : sug.role === 'enroute'
                                  ? 'En-route Stop'
                                  : 'Must-See Sightseeing'
                            return (
                              <div key={sug.id} className="py-2.5 first:pt-1 last:pb-0 flex items-center justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                                    {sug.name}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                    {roleLabel} · {sug.stayDays} {sug.stayDays === 1 ? 'day' : 'days'}
                                    {sug.distanceHint ? ` · ${sug.distanceHint}` : ''}
                                  </div>
                                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                                    {sug.whyVisit}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => toggleGuideStop(sug)}
                                  className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1 transition-colors ${
                                    added
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100'
                                  }`}
                                >
                                  {added ? (
                                    <>
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Added</span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>Add Stop</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    {activeGuideBrief && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setShowHandbook(prev => !prev)}
                          className="w-full min-h-[44px] px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                        >
                          <span>First-Timer Handbook · Season, Permits &amp; Tips</span>
                          {showHandbook ? (
                            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                        </button>

                        {showHandbook && (
                          <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                            <div>
                              <div className="font-semibold text-slate-800 dark:text-slate-200">Best Months to Go</div>
                              <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                                {activeGuideBrief.bestMonths}
                              </p>
                            </div>
                            <div>
                              <div className="font-semibold text-slate-800 dark:text-slate-200">Permits &amp; Connectivity</div>
                              <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                                {activeGuideBrief.permitsAndDocs}
                              </p>
                            </div>
                            {activeGuideBrief.beginnerTips.length > 0 && (
                              <div>
                                <div className="font-semibold text-slate-800 dark:text-slate-200">Local Guide Safety &amp; Pacing Tips</div>
                                <ul className="mt-1 space-y-1 text-slate-600 dark:text-slate-400">
                                  {activeGuideBrief.beginnerTips.map((tip, i) => (
                                    <li key={i} className="leading-relaxed flex items-start gap-1.5">
                                      <span className="text-slate-400 mt-1 text-[6px]">●</span>
                                      <span>{tip}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {activeGuideBrief.localFoods.length > 0 && (
                              <div>
                                <div className="font-semibold text-slate-800 dark:text-slate-200">Must-Try Local Food</div>
                                <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                                  {activeGuideBrief.localFoods.join(' · ')}
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </aside>
            )}
          </div>
        </div>
      )}

      {loading && (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto w-full">
          <div className="w-16 h-16 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-center shadow-sm">
            <div className="w-8 h-8 border-[3px] border-sky-500 border-t-transparent rounded-full animate-spin" />
          </div>
          <h3 className="mt-5 text-lg font-bold text-slate-900 dark:text-white tracking-tight">
            Building your {effectiveDestination} itinerary
          </h3>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed transition-opacity duration-200">
            {loadingPhases[loadingPhaseIdx]}
          </p>
          <div className="mt-5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{daysCount || 1} Days</span>
            <span aria-hidden="true">·</span>
            <span>{form.mode}</span>
            <span aria-hidden="true">·</span>
            <span>₹{totalBudget.toLocaleString('en-IN')}</span>
          </div>
        </div>
      )}
    </div>
  )
}
