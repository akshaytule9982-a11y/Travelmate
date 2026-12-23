import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Bike,
  Car,
  ChevronDown,
  ChevronUp,
  Coffee,
  Compass,
  CornerUpLeft,
  CornerUpRight,
  Footprints,
  Fuel,
  Globe2,
  Hotel,
  Layers,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minus,
  Mountain,
  Navigation,
  Plus,
  RotateCw,
  Route,
  Search,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import LibreMapsNavCanvas from './LibreMapsNavCanvas'
import { getPermissionStatus, requestAppPermission } from '../lib/permissions'
import {
  ComputedRoute,
  MapLayerMode,
  NavPoint,
  NavTripOption,
  TravelMode,
  extractTripStops,
  formatEtaClock,
  formatNavDistance,
  formatNavDuration,
  loadSavedTripsForNav,
  reverseGeocodeNominatim,
  searchNearbyPlacesWithNominatim,
  searchPlacesWithNominatim,
} from '../lib/navigationRouting'
import { haversineKm } from '../lib/geoDistance'

interface TripNavigationMapProps {
  trip?: any
  standalone?: boolean
  onBack?: () => void
}

function getManeuverIcon(maneuver?: string, modifier?: string) {
  const m = `${maneuver || ''} ${modifier || ''}`.toLowerCase()
  if (m.includes('left')) return CornerUpLeft
  if (m.includes('right')) return CornerUpRight
  if (m.includes('roundabout') || m.includes('rotary') || m.includes('uturn')) return RotateCw
  if (m.includes('arrive')) return MapPin
  return ArrowUp
}

function getLaneSymbol(indications: string[]): string {
  const joined = indications.join(' ').toLowerCase()
  if (joined.includes('uturn')) return '↶'
  if (joined.includes('sharp left')) return '↙'
  if (joined.includes('slight left')) return '↖'
  if (joined.includes('left')) return '↰'
  if (joined.includes('sharp right')) return '↘'
  if (joined.includes('slight right')) return '↗'
  if (joined.includes('right')) return '↱'
  return '↑'
}

function formatRoadTags(classes?: string[]): string[] {
  if (!classes || classes.length === 0) return []
  const labels: string[] = []
  if (classes.includes('toll')) labels.push('Toll')
  if (classes.includes('tunnel')) labels.push('Tunnel')
  if (classes.includes('bridge')) labels.push('Bridge')
  if (classes.includes('ferry')) labels.push('Ferry')
  if (classes.includes('unpaved')) labels.push('Unpaved')
  return labels
}

const NEARBY_CATEGORIES = [
  { id: 'cafe', label: 'Cafes', query: 'cafe', Icon: Coffee },
  { id: 'fuel', label: 'Fuel', query: 'fuel station', Icon: Fuel },
  { id: 'hotel', label: 'Stays', query: 'hotel', Icon: Hotel },
  { id: 'sights', label: 'Sights', query: 'tourist attraction', Icon: Compass },
] as const

export default function TripNavigationMap({
  trip,
  standalone = false,
  onBack,
}: TripNavigationMapProps) {
  const tripStops = useMemo<NavPoint[]>(() => (trip ? extractTripStops(trip) : []), [trip])

  const [originPoint, setOriginPoint] = useState<NavPoint | null>(
    tripStops.length >= 2 ? tripStops[0] : null
  )
  const [destPoint, setDestPoint] = useState<NavPoint | null>(
    tripStops.length >= 1 ? tripStops[tripStops.length - 1] : null
  )
  const [intermediateStops, setIntermediateStops] = useState<NavPoint[]>(
    tripStops.length > 2 ? tripStops.slice(1, -1) : []
  )
  const [activeTripTitle, setActiveTripTitle] = useState<string | null>(
    trip ? String(trip.title || trip.destination || '').trim() || null : null
  )
  const [directionsOpen, setDirectionsOpen] = useState<boolean>(tripStops.length >= 2)

  const [travelMode, setTravelMode] = useState<TravelMode>('DRIVING')
  const [layer, setLayer] = useState<MapLayerMode>('roadmap')
  const [layerMenuOpen, setLayerMenuOpen] = useState(false)
  const [is3D, setIs3D] = useState(false)
  const [mapBearing, setMapBearing] = useState(0)
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>({
    lat: tripStops[0]?.lat || 20.5937,
    lng: tripStops[0]?.lng || 78.9629,
  })
  const [isNavigating, setIsNavigating] = useState(false)
  const [voiceEnabled, setVoiceEnabled] = useState(false)
  const [stepsOpen, setStepsOpen] = useState(true)
  const [breakdownTab, setBreakdownTab] = useState<'roads' | 'turns'>('roads')
  const [stopsExpanded, setStopsExpanded] = useState(false)

  const [route, setRoute] = useState<ComputedRoute | null>(null)
  const [activeStepIdx, setActiveStepIdx] = useState(0)

  const [userLocation, setUserLocation] = useState<{
    lat: number
    lng: number
    heading?: number | null
  } | null>(null)
  const [userLocationLabel, setUserLocationLabel] = useState<string | null>(null)
  const [userRoadInfo, setUserRoadInfo] = useState<{
    road?: string
    locality?: string
    city?: string
  } | null>(null)
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'granted' | 'denied'>('idle')
  const [toast, setToast] = useState<string | null>(null)
  const lastGeocodedCoordRef = useRef<{ lat: number; lng: number } | null>(null)

  const [fitBoundsSignal, setFitBoundsSignal] = useState(1)
  const [recenterUserSignal, setRecenterUserSignal] = useState(0)
  const [resetNorthSignal, setResetNorthSignal] = useState(0)
  const [zoomDeltaSignal, setZoomDeltaSignal] = useState({ seq: 0, delta: 0 })
  const [focusCoordSignal, setFocusCoordSignal] = useState<{
    lat: number
    lng: number
    seq: number
  } | null>(null)

  const [destQuery, setDestQuery] = useState('')
  const [destResults, setDestResults] = useState<NavPoint[]>([])
  const [searchingDest, setSearchingDest] = useState(false)
  const [destFocused, setDestFocused] = useState(false)

  const [originQuery, setOriginQuery] = useState('')
  const [originResults, setOriginResults] = useState<NavPoint[]>([])
  const [searchingOrigin, setSearchingOrigin] = useState(false)
  const [originFocused, setOriginFocused] = useState(false)

  const [nearbyCategory, setNearbyCategory] = useState<string | null>(null)
  const [nearbyResults, setNearbyResults] = useState<NavPoint[]>([])
  const [searchingNearby, setSearchingNearby] = useState(false)

  const [tripDrawerTab, setTripDrawerTab] = useState<'yours' | 'scenic'>('yours')

  const originInputRef = useRef<HTMLInputElement | null>(null)
  const watchIdRef = useRef<number | null>(null)

  const savedTrips = useMemo<NavTripOption[]>(() => loadSavedTripsForNav(), [])
  const userTripsList = useMemo(
    () => savedTrips.filter(t => ['Ongoing', 'Completed', 'Saved'].includes(t.badge)),
    [savedTrips]
  )
  const scenicRoutesList = useMemo(
    () => savedTrips.filter(t => !['Ongoing', 'Completed', 'Saved'].includes(t.badge)),
    [savedTrips]
  )

  useEffect(() => {
    if (userTripsList.length === 0) setTripDrawerTab('scenic')
  }, [userTripsList.length])

  const waypoints = useMemo<NavPoint[]>(() => {
    if (directionsOpen && originPoint && destPoint) {
      return [originPoint, ...intermediateStops, destPoint]
    }
    if (destPoint) {
      return [destPoint]
    }
    return []
  }, [directionsOpen, originPoint, intermediateStops, destPoint])

  useEffect(() => {
    if (!trip) return
    const pts = extractTripStops(trip)
    setActiveTripTitle(String(trip.title || trip.destination || '').trim() || null)
    if (pts.length >= 2) {
      setOriginPoint(pts[0])
      setIntermediateStops(pts.slice(1, -1))
      setDestPoint(pts[pts.length - 1])
      setDirectionsOpen(true)
    } else if (pts.length === 1) {
      setOriginPoint(null)
      setIntermediateStops([])
      setDestPoint(pts[0])
      setDirectionsOpen(false)
    }
    setIsNavigating(false)
    setActiveStepIdx(0)
    setFitBoundsSignal(s => s + 1)
  }, [trip])

  const getDevicePosition = useCallback((): Promise<GeolocationPosition> => {
    return new Promise((resolve, reject) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        reject(new Error('Geolocation unsupported'))
        return
      }
      let settled = false
      let failures = 0
      const finishOk = (pos: GeolocationPosition) => {
        if (settled) return
        settled = true
        resolve(pos)
      }
      const finishErr = (err: GeolocationPositionError) => {
        failures += 1
        if (!settled && failures >= 2) {
          settled = true
          reject(err)
        }
      }
      // Fast cached / network fix first so origin & route calculate immediately
      navigator.geolocation.getCurrentPosition(finishOk, finishErr, {
        enableHighAccuracy: false,
        timeout: 1800,
        maximumAge: 180000,
      })
      // Concurrent high-accuracy GPS fix as backup / refinement
      navigator.geolocation.getCurrentPosition(finishOk, finishErr, {
        enableHighAccuracy: true,
        timeout: 5500,
        maximumAge: 15000,
      })
    })
  }, [])

  const syncLocationLabel = useCallback(async (lat: number, lng: number) => {
    const prev = lastGeocodedCoordRef.current
    if (prev && haversineKm(prev.lat, prev.lng, lat, lng) < 0.25) return
    lastGeocodedCoordRef.current = { lat, lng }
    try {
      const resolved = await reverseGeocodeNominatim(lat, lng)
      if (resolved) {
        setUserRoadInfo({
          road: resolved.road,
          locality: resolved.locality,
          city: resolved.city,
        })
      }
      if (resolved?.name && resolved.name !== 'Dropped Pin') {
        setUserLocationLabel(resolved.name)
      } else if (resolved?.subtitle) {
        setUserLocationLabel(resolved.subtitle)
      }
    } catch {}
  }, [])

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('denied')
      return
    }
    let cancelled = false
    const startGps = async () => {
      const currentPerm = getPermissionStatus('location')
      if (currentPerm === 'denied') {
        setGpsStatus('denied')
        return
      }
      setGpsStatus('locating')
      const allowed = await requestAppPermission(
        'location',
        'Allow TravelMate to use your GPS location to show your position and calculate routes from where you are.',
        { background: true }
      )
      if (cancelled) return
      if (!allowed) {
        setGpsStatus('denied')
        return
      }
      try {
        const pos = await getDevicePosition()
        if (cancelled) return
        const loc = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          heading: pos.coords.heading,
        }
        setUserLocation(loc)
        setGpsStatus('granted')
        void syncLocationLabel(loc.lat, loc.lng)
        if (!trip) {
          setMapCenter({ lat: loc.lat, lng: loc.lng })
          setRecenterUserSignal(s => s + 1)
        }

        if (watchIdRef.current === null) {
          watchIdRef.current = navigator.geolocation.watchPosition(
            update => {
              const nextLoc = {
                lat: update.coords.latitude,
                lng: update.coords.longitude,
                heading: update.coords.heading,
              }
              setUserLocation(nextLoc)
              void syncLocationLabel(nextLoc.lat, nextLoc.lng)
            },
            () => {},
            { enableHighAccuracy: true, maximumAge: 5000 }
          )
        }
      } catch {
        if (!cancelled) setGpsStatus('denied')
      }
    }
    void startGps()
    return () => {
      cancelled = true
    }
  }, [trip, getDevicePosition, syncLocationLabel])

  // Auto-populate origin with user's live location whenever a search destination is waiting for GPS
  useEffect(() => {
    if (directionsOpen && destPoint && !originPoint && userLocation) {
      setOriginPoint({
        id: 'my-location',
        name: userLocationLabel ? `My Location (${userLocationLabel})` : 'My Location',
        lat: userLocation.lat,
        lng: userLocation.lng,
      })
      setFitBoundsSignal(s => s + 1)
    }
  }, [directionsOpen, destPoint, originPoint, userLocation, userLocationLabel])

  // Advance active turn step automatically during real GPS navigation across entire route
  useEffect(() => {
    if (!isNavigating || !userLocation || !route?.steps?.length) return
    let bestIdx = activeStepIdx
    let closestIdx = activeStepIdx
    let closestDistKm = Infinity
    for (let i = activeStepIdx; i < route.steps.length; i++) {
      const st = route.steps[i]
      const dLoc = haversineKm(userLocation.lat, userLocation.lng, st.location[0], st.location[1])
      const dMid = st.midpoint
        ? haversineKm(userLocation.lat, userLocation.lng, st.midpoint[0], st.midpoint[1])
        : dLoc
      const dMin = Math.min(dLoc, dMid)
      if (dMin < closestDistKm) {
        closestDistKm = dMin
        closestIdx = i
      }
      if (i > activeStepIdx && dMin <= 0.22) {
        bestIdx = i
      }
    }
    if (bestIdx === activeStepIdx && closestIdx > activeStepIdx && closestDistKm <= 0.65) {
      bestIdx = closestIdx
    }
    if (bestIdx > activeStepIdx) {
      setActiveStepIdx(bestIdx)
    }
  }, [isNavigating, userLocation, route, activeStepIdx])

  useEffect(() => {
    const q = destQuery.trim()
    if (q.length < 2) {
      setDestResults([])
      setSearchingDest(false)
      return
    }
    setSearchingDest(true)
    const controller = new AbortController()
    const t = setTimeout(async () => {
      const found = await searchPlacesWithNominatim(q, controller.signal)
      if (controller.signal.aborted) return
      setDestResults(found)
      setSearchingDest(false)
    }, 160)
    return () => {
      clearTimeout(t)
      controller.abort()
    }
  }, [destQuery])

  useEffect(() => {
    const q = originQuery.trim()
    if (q.length < 2) {
      setOriginResults([])
      setSearchingOrigin(false)
      return
    }
    setSearchingOrigin(true)
    const controller = new AbortController()
    const t = setTimeout(async () => {
      const found = await searchPlacesWithNominatim(q, controller.signal)
      if (controller.signal.aborted) return
      setOriginResults(found)
      setSearchingOrigin(false)
    }, 160)
    return () => {
      clearTimeout(t)
      controller.abort()
    }
  }, [originQuery])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 2400)
    return () => clearTimeout(t)
  }, [toast])

  const stopGpsWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      try {
        navigator.geolocation.clearWatch(watchIdRef.current)
      } catch {}
      watchIdRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => {
      stopGpsWatch()
      try {
        window.speechSynthesis?.cancel()
      } catch {}
    }
  }, [stopGpsWatch])

  useEffect(() => {
    if (!voiceEnabled || !isNavigating || !route?.steps?.[activeStepIdx]) return
    const step = route.steps[activeStepIdx]
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
        const msg = new SpeechSynthesisUtterance(
          `${step.distanceMeters > 40 ? `In ${formatNavDistance(step.distanceMeters)}, ` : ''}${step.instruction}`
        )
        msg.rate = 1.0
        window.speechSynthesis.speak(msg)
      }
    } catch {}
  }, [activeStepIdx, isNavigating, voiceEnabled, route])

  const requestLiveGps = useCallback(
    async (startWatching = false, assignAsOrigin = false) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setGpsStatus('denied')
        setToast('Location unavailable')
        return
      }
      setGpsStatus('locating')
      const allowed = await requestAppPermission(
        'location',
        'Allow TravelMate to access your current GPS location to calculate routes from your position.'
      )
      if (!allowed) {
        setGpsStatus('denied')
        setToast('Location permission declined')
        return
      }
      try {
        const pos = await getDevicePosition()
        const loc = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          heading: pos.coords.heading,
        }
        setUserLocation(loc)
        setGpsStatus('granted')
        setMapCenter({ lat: loc.lat, lng: loc.lng })
        void syncLocationLabel(loc.lat, loc.lng)
        if (assignAsOrigin) {
          setOriginPoint({
            id: 'my-location',
            name: userLocationLabel ? `My Location (${userLocationLabel})` : 'My Location',
            lat: loc.lat,
            lng: loc.lng,
          })
          setOriginQuery('')
          setOriginFocused(false)
        }
        setRecenterUserSignal(s => s + 1)
      } catch {
        setGpsStatus('denied')
        setToast('Could not read GPS location — allow browser location or enter start city')
        return
      }

      if (startWatching) {
        stopGpsWatch()
        watchIdRef.current = navigator.geolocation.watchPosition(
          pos => {
            const nextLoc = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              heading: pos.coords.heading,
            }
            setUserLocation(nextLoc)
            void syncLocationLabel(nextLoc.lat, nextLoc.lng)
          },
          () => {},
          { enableHighAccuracy: true, maximumAge: 3000 }
        )
      }
    },
    [stopGpsWatch, getDevicePosition, syncLocationLabel, userLocationLabel]
  )

  const handleMapDropPin = useCallback(
    async (lat: number, lng: number) => {
      setLayerMenuOpen(false)
      if (isNavigating || directionsOpen) return
      const initialPin: NavPoint = {
        id: `pin-${lat.toFixed(5)}-${lng.toFixed(5)}`,
        name: 'Dropped Pin',
        subtitle: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        lat,
        lng,
      }
      setActiveTripTitle(null)
      setNearbyCategory(null)
      setNearbyResults([])
      setDestPoint(initialPin)
      setIntermediateStops([])
      setDirectionsOpen(false)
      setActiveStepIdx(0)
      setStepsOpen(false)

      const resolved = await reverseGeocodeNominatim(lat, lng)
      setDestPoint(curr => (curr?.id === initialPin.id ? resolved : curr))
    },
    [isNavigating, directionsOpen]
  )

  const handleSelectDestination = (place: NavPoint) => {
    setActiveTripTitle(null)
    setDestPoint(place)
    setDestQuery('')
    setDestResults([])
    setDestFocused(false)
    setNearbyCategory(null)
    setNearbyResults([])
    setLayerMenuOpen(false)
    setIntermediateStops([])
    setIsNavigating(false)
    setActiveStepIdx(0)
    setStepsOpen(true)
    setBreakdownTab('roads')
    setDirectionsOpen(true)

    if (!directionsOpen || !originPoint || originPoint.id === 'my-location') {
      if (userLocation) {
        setOriginPoint({
          id: 'my-location',
          name: userLocationLabel ? `My Location (${userLocationLabel})` : 'My Location',
          lat: userLocation.lat,
          lng: userLocation.lng,
        })
      } else {
        setOriginPoint(null)
        void requestLiveGps(true, true)
      }
    }

    setFitBoundsSignal(s => s + 1)
  }

  const handleSelectSavedTrip = (opt: NavTripOption) => {
    const pts = opt.stops
    if (pts.length === 0) return
    setLayerMenuOpen(false)
    setNearbyCategory(null)
    setNearbyResults([])
    setActiveTripTitle(opt.title)
    setIsNavigating(false)
    setActiveStepIdx(0)
    setStepsOpen(true)
    setBreakdownTab('roads')
    setStopsExpanded(false)

    if (pts.length >= 2) {
      setOriginPoint(pts[0])
      setIntermediateStops(pts.slice(1, -1))
      setDestPoint(pts[pts.length - 1])
      setDirectionsOpen(true)
    } else {
      setOriginPoint(null)
      setIntermediateStops([])
      setDestPoint(pts[0])
      setDirectionsOpen(false)
    }
    setFitBoundsSignal(s => s + 1)
  }

  const handleSelectOrigin = (place: NavPoint) => {
    setOriginPoint(place)
    setOriginQuery('')
    setOriginResults([])
    setOriginFocused(false)
    setIntermediateStops([])
    setActiveStepIdx(0)
    setFitBoundsSignal(s => s + 1)
  }

  const handleSubmitDestQuery = async () => {
    const q = destQuery.trim()
    if (!q) return
    if (destResults.length > 0) {
      handleSelectDestination(destResults[0])
      return
    }
    setSearchingDest(true)
    const found = await searchPlacesWithNominatim(q)
    setSearchingDest(false)
    if (found.length > 0) {
      handleSelectDestination(found[0])
    } else {
      setToast(`No results for "${q}"`)
    }
  }

  const handleSubmitOriginQuery = async () => {
    const q = originQuery.trim()
    if (!q) return
    if (originResults.length > 0) {
      handleSelectOrigin(originResults[0])
      return
    }
    setSearchingOrigin(true)
    const found = await searchPlacesWithNominatim(q)
    setSearchingOrigin(false)
    if (found.length > 0) {
      handleSelectOrigin(found[0])
    } else {
      setToast(`No results for "${q}"`)
    }
  }

  const handleNearbyCategory = async (catId: string, query: string) => {
    if (nearbyCategory === catId) {
      setNearbyCategory(null)
      setNearbyResults([])
      return
    }
    setNearbyCategory(catId)
    setSearchingNearby(true)
    const anchor = userLocation || mapCenter
    const found = await searchNearbyPlacesWithNominatim(query, anchor)
    setNearbyResults(found)
    setSearchingNearby(false)
    if (found.length === 0) {
      setToast(`No ${query} found nearby`)
    }
  }

  const handleOpenDirections = () => {
    if (!destPoint) return
    setLayerMenuOpen(false)
    setDirectionsOpen(true)
    setActiveStepIdx(0)

    if (userLocation) {
      setOriginPoint({
        id: 'my-location',
        name: 'My Location',
        lat: userLocation.lat,
        lng: userLocation.lng,
      })
      setFitBoundsSignal(s => s + 1)
      return
    }

    if (gpsStatus !== 'denied' && typeof navigator !== 'undefined' && navigator.geolocation) {
      requestLiveGps(false, true)
    }
    setTimeout(() => originInputRef.current?.focus(), 80)
  }

  const handleSwapEndpoints = () => {
    if (!originPoint && !destPoint) return
    const nextOrigin = destPoint
    const nextDest = originPoint
    setOriginPoint(nextOrigin)
    setDestPoint(nextDest)
    setIntermediateStops(prev => [...prev].reverse())
    setActiveStepIdx(0)
    setFitBoundsSignal(s => s + 1)
  }

  const handleClearAll = () => {
    setActiveTripTitle(null)
    setDestPoint(null)
    setOriginPoint(null)
    setIntermediateStops([])
    setDirectionsOpen(false)
    setIsNavigating(false)
    setIs3D(false)
    setStepsOpen(false)
    setStopsExpanded(false)
    setRoute(null)
    setDestQuery('')
    setOriginQuery('')
    setNearbyCategory(null)
    setNearbyResults([])
    setLayerMenuOpen(false)
    stopGpsWatch()
    setFitBoundsSignal(s => s + 1)
  }

  const handleStartTurnByTurn = () => {
    setLayerMenuOpen(false)
    if (isNavigating) {
      setIsNavigating(false)
      setIs3D(false)
      setStepsOpen(true)
      stopGpsWatch()
      setFitBoundsSignal(s => s + 1)
      return
    }
    if (!originPoint || !destPoint) {
      originInputRef.current?.focus()
      return
    }
    setIsNavigating(true)
    setIs3D(true)
    setStepsOpen(false)
    setActiveStepIdx(0)
    if (!userLocation) {
      setUserLocation({ lat: originPoint.lat, lng: originPoint.lng, heading: 0 })
    }
    requestLiveGps(true, false)
  }

  const handleNavigateToStop = (stop: NavPoint) => {
    setNearbyCategory(null)
    setNearbyResults([])
    if (userLocation) {
      setOriginPoint({
        id: 'my-location',
        name: 'My Location',
        lat: userLocation.lat,
        lng: userLocation.lng,
      })
    } else if (!originPoint && destPoint && destPoint.id !== stop.id) {
      setOriginPoint(destPoint)
    }
    setDestPoint(stop)
    setIntermediateStops([])
    setDirectionsOpen(true)
    setFitBoundsSignal(s => s + 1)
  }

  const activeStep = route?.steps?.[activeStepIdx] || null
  const nextStep = route?.steps?.[activeStepIdx + 1] || null
  const ManeuverIcon = getManeuverIcon(activeStep?.maneuver, activeStep?.modifier)
  const NextManeuverIcon = getManeuverIcon(nextStep?.maneuver, nextStep?.modifier)

  const remainingTotals = useMemo(() => {
    if (!route) return { meters: 0, seconds: 0 }
    if (!isNavigating || route.steps.length === 0) {
      return { meters: route.distanceMeters, seconds: route.durationSeconds }
    }
    const rest = route.steps.slice(activeStepIdx)
    const remM = rest.reduce((sum, s) => sum + (s.distanceMeters || 0), 0)
    const remS = rest.reduce((sum, s) => sum + (s.durationSeconds || 0), 0)
    return {
      meters: remM > 0 ? remM : route.distanceMeters,
      seconds: remS > 0 ? remS : route.durationSeconds,
    }
  }, [route, isNavigating, activeStepIdx])

  const navProgressPct = useMemo(() => {
    if (!isNavigating || !route || route.steps.length <= 1) return 0
    return Math.min(100, Math.round((activeStepIdx / (route.steps.length - 1)) * 100))
  }, [isNavigating, route, activeStepIdx])

  const approxStraightKm =
    destPoint && userLocation
      ? haversineKm(userLocation.lat, userLocation.lng, destPoint.lat, destPoint.lng)
      : null

  const travelingRoadLabel = useMemo(() => {
    if (isNavigating && activeStep) {
      if (activeStep.ref && activeStep.roadName && !activeStep.roadName.includes(activeStep.ref)) {
        return `${activeStep.ref} · ${activeStep.roadName}`
      }
      if (activeStep.roadName) return activeStep.roadName
      if (activeStep.ref) return activeStep.ref
      if (userRoadInfo?.road) return userRoadInfo.road
      if (activeStep.roadType) return activeStep.roadType
    }
    return userRoadInfo?.road || userLocationLabel || null
  }, [isNavigating, activeStep, userRoadInfo, userLocationLabel])

  const travelingLocalityLabel = useMemo(() => {
    const parts = [userRoadInfo?.locality, userRoadInfo?.city].filter(
      (p, idx, arr): p is string =>
        Boolean(p) &&
        p!.toLowerCase() !== (travelingRoadLabel || '').toLowerCase() &&
        arr.indexOf(p) === idx
    )
    if (parts.length > 0) return parts.join(', ')
    if (isNavigating && activeStep?.destinations) return activeStep.destinations
    return null
  }, [userRoadInfo, travelingRoadLabel, isNavigating, activeStep])

  const containerClass = standalone
    ? 'fixed inset-0 z-[220] bg-slate-100 dark:bg-slate-950 font-["Plus_Jakarta_Sans",sans-serif] overflow-hidden select-none'
    : 'relative w-full h-[76vh] min-h-[580px] rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-sm bg-slate-100 dark:bg-slate-950 font-["Plus_Jakarta_Sans",sans-serif] select-none'

  return (
    <div className={containerClass}>
      {/* FULL-BLEED TRAVELMATE MAP CANVAS */}
      <div className="absolute inset-0">
        <LibreMapsNavCanvas
          waypoints={waypoints}
          nearbyPins={nearbyResults}
          userLocation={userLocation}
          travelingRoadLabel={travelingRoadLabel}
          travelingLocalityLabel={travelingLocalityLabel}
          travelMode={travelMode}
          layer={layer}
          is3D={is3D}
          isNavigating={isNavigating}
          fitBoundsSignal={fitBoundsSignal}
          recenterUserSignal={recenterUserSignal}
          resetNorthSignal={resetNorthSignal}
          zoomDeltaSignal={zoomDeltaSignal}
          focusCoordSignal={focusCoordSignal}
          activeManeuverCoord={activeStep?.location || null}
          onSelectStop={handleNavigateToStop}
          onSelectNearbyPin={handleSelectDestination}
          onMapClick={handleMapDropPin}
          onBearingChange={setMapBearing}
          onCenterChange={setMapCenter}
          onRouteComputed={setRoute}
        />
      </div>

      {/* ON-MAP LIVE TRAVELING ROAD & VILLAGE INDICATOR */}
      {!isNavigating && userLocation && travelingRoadLabel && (
        <button
          type="button"
          onClick={() => setRecenterUserSignal(s => s + 1)}
          title="Center on your current road"
          className="absolute top-3 left-16 right-16 sm:left-[434px] sm:right-20 sm:top-4 z-20 mx-auto w-fit max-w-[calc(100%-8.5rem)] sm:max-w-[380px] px-3.5 py-2 rounded-2xl bg-white/92 dark:bg-slate-900/92 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-[0_8px_24px_rgba(15,23,42,0.16)] flex items-center gap-2.5 text-left cursor-pointer active:scale-[0.98] transition"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-[#0A84FF] ring-4 ring-[#0A84FF]/20 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 dark:text-white truncate leading-tight">
              {travelingRoadLabel}
            </div>
            {travelingLocalityLabel && (
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                {travelingLocalityLabel}
              </div>
            )}
          </div>
        </button>
      )}

      {/* MOBILE TOP-LEFT BACK BUTTON */}
      {standalone && onBack && !isNavigating && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="sm:hidden absolute top-3 left-3 z-20 min-w-[44px] min-h-[44px] rounded-2xl bg-white/92 dark:bg-slate-900/92 backdrop-blur-2xl text-slate-900 dark:text-white shadow-[0_8px_24px_rgba(15,23,42,0.16)] border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-center cursor-pointer active:scale-95 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
      )}

      {/* TOP ACTIVE TURN-BY-TURN GUIDANCE HUD */}
      {isNavigating && (
        <div className="absolute top-3 left-3 right-16 sm:right-auto sm:left-4 sm:w-[410px] z-30">
          <div className="rounded-3xl bg-[#0F5132]/95 dark:bg-slate-900/95 backdrop-blur-2xl text-white shadow-[0_18px_48px_rgba(15,23,42,0.45)] border border-white/15 overflow-hidden">
            <div className="px-4 py-3.5 flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                <ManeuverIcon className="w-7 h-7" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="text-2xl font-bold tracking-tight tabular-nums leading-none shrink-0">
                    {activeStep
                      ? formatNavDistance(activeStep.distanceMeters)
                      : route
                        ? formatNavDistance(route.distanceMeters)
                        : '0 m'}
                  </div>
                  {activeStep?.ref && (
                    <span className="px-1.5 py-0.5 rounded bg-white text-slate-900 text-[11px] font-extrabold tracking-tight shrink-0">
                      {activeStep.ref}
                    </span>
                  )}
                  {(activeStep?.roadName || activeStep?.roadType) && (
                    <span className="text-xs font-semibold text-emerald-100 truncate">
                      {activeStep.roadName || activeStep.roadType}
                    </span>
                  )}
                </div>
                <div className="text-sm text-white/95 font-semibold truncate mt-1">
                  {activeStep?.instruction || destPoint?.name || 'Follow highlighted route'}
                </div>
                {(activeStep?.exits || activeStep?.destinations || activeStep?.rotaryName || (activeStep?.classes && activeStep.classes.length > 0)) && (
                  <div className="text-[11px] text-emerald-100/90 truncate mt-0.5">
                    {[
                      activeStep.exits ? `Exit ${activeStep.exits}` : null,
                      activeStep.destinations ? `Towards ${activeStep.destinations}` : null,
                      activeStep.rotaryName ? `Via ${activeStep.rotaryName}` : null,
                      ...formatRoadTags(activeStep.classes),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
              </div>
            </div>

            {/* Lane Guidance Bar (Google Maps style) */}
            {((activeStep?.lanes && activeStep.lanes.length > 0) ||
              (nextStep?.lanes && nextStep.lanes.length > 0)) && (
              <div className="bg-black/25 px-4 py-1.5 flex items-center justify-between border-t border-white/10">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-100/80">
                  Lane Guidance
                </span>
                <div className="flex items-center gap-2">
                  {(activeStep?.lanes && activeStep.lanes.length > 0
                    ? activeStep.lanes
                    : nextStep!.lanes!
                  ).map((ln, lIdx) => (
                    <span
                      key={lIdx}
                      className={`w-6 h-6 rounded-md flex items-center justify-center text-sm font-bold ${
                        ln.valid
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'bg-white/10 text-white/40'
                      }`}
                    >
                      {getLaneSymbol(ln.indications)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {nextStep && (
              <div className="bg-black/35 px-4 py-2 flex items-center gap-2 text-xs text-emerald-50 border-t border-white/10">
                <span className="font-semibold text-emerald-200/80 shrink-0">Then</span>
                <NextManeuverIcon className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                {nextStep.ref && (
                  <span className="px-1 py-0.5 rounded bg-white/90 text-slate-900 text-[10px] font-bold shrink-0">
                    {nextStep.ref}
                  </span>
                )}
                <span className="truncate">{nextStep.roadName || nextStep.instruction}</span>
              </div>
            )}

            <div className="h-[3px] w-full bg-black/30">
              <div
                className="h-full bg-emerald-400 transition-all duration-300"
                style={{ width: `${Math.max(4, navProgressPct)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* TRANSIENT TOAST */}
      {toast && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-slate-900/95 text-white text-xs font-semibold shadow-lg border border-white/10 whitespace-nowrap">
          {toast}
        </div>
      )}

      {/* RIGHT PRECISION CONTROL RAIL */}
      <div
        className={`absolute right-3 sm:right-4 z-20 flex flex-col items-end gap-2.5 ${
          isNavigating ? 'top-3' : 'top-3 sm:top-4'
        }`}
      >
        <div className="relative flex items-start gap-2">
          {layerMenuOpen && (
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl rounded-2xl p-2 shadow-[0_14px_38px_rgba(15,23,42,0.22)] border border-slate-200/80 dark:border-slate-700/80 grid grid-cols-3 gap-1.5 w-[236px]">
              {(
                [
                  { id: 'roadmap', label: 'Explore', Icon: MapIcon },
                  { id: 'satellite', label: 'Satellite', Icon: Globe2 },
                  { id: 'terrain', label: 'Terrain', Icon: Mountain },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = layer === id
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setLayer(id)
                      setLayerMenuOpen(false)
                    }}
                    className={`min-h-[54px] py-2 px-1.5 rounded-xl flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer transition whitespace-nowrap ${
                      active
                        ? 'bg-slate-900 dark:bg-sky-500 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>
          )}

          <div className="flex flex-col bg-white/92 dark:bg-slate-900/92 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-700/80 rounded-2xl shadow-[0_8px_24px_rgba(15,23,42,0.16)] overflow-hidden">
            <button
              type="button"
              onClick={() => setLayerMenuOpen(v => !v)}
              aria-label="Map Layers"
              title="Map style"
              className={`w-11 h-11 flex items-center justify-center border-b border-slate-200/80 dark:border-slate-800 cursor-pointer transition-colors ${
                layerMenuOpen
                  ? 'text-sky-600 dark:text-sky-400 bg-sky-50/70 dark:bg-sky-950/40'
                  : 'text-slate-700 dark:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-800'
              }`}
            >
              <Layers className="w-[18px] h-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => requestLiveGps(false, directionsOpen && !originPoint)}
              aria-label="My Location"
              title="Center on my GPS location"
              className="w-11 h-11 flex items-center justify-center text-sky-600 dark:text-sky-400 hover:bg-slate-100/80 dark:hover:bg-slate-800 cursor-pointer transition-colors"
            >
              <Navigation
                className="w-[17px] h-[17px]"
                fill={gpsStatus === 'granted' ? 'currentColor' : 'none'}
              />
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIs3D(v => !v)}
          aria-label="Toggle 3D perspective"
          title="3D perspective"
          className={`w-11 h-11 rounded-2xl border shadow-[0_8px_24px_rgba(15,23,42,0.16)] backdrop-blur-2xl flex items-center justify-center text-xs font-bold tracking-tight cursor-pointer transition ${
            is3D
              ? 'bg-slate-900 dark:bg-sky-500 text-white border-slate-900 dark:border-sky-500'
              : 'bg-white/92 dark:bg-slate-900/92 text-slate-800 dark:text-slate-100 border-slate-200/80 dark:border-slate-700/80 hover:bg-white dark:hover:bg-slate-800'
          }`}
        >
          3D
        </button>

        {Math.abs(mapBearing) > 3 && (
          <button
            type="button"
            onClick={() => setResetNorthSignal(s => s + 1)}
            aria-label="Reset map north"
            title="Snap North"
            className="w-11 h-11 rounded-2xl bg-white/92 dark:bg-slate-900/92 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-[0_8px_24px_rgba(15,23,42,0.16)] flex items-center justify-center cursor-pointer hover:bg-white dark:hover:bg-slate-800 transition"
          >
            <Compass
              className="w-[18px] h-[18px] text-rose-500 transition-transform"
              style={{ transform: `rotate(${-mapBearing}deg)` }}
            />
          </button>
        )}

        {waypoints.length >= 2 && !isNavigating && (
          <button
            type="button"
            onClick={() => setFitBoundsSignal(s => s + 1)}
            aria-label="Fit entire route"
            title="Fit route to screen"
            className="w-11 h-11 rounded-2xl bg-white/92 dark:bg-slate-900/92 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-[0_8px_24px_rgba(15,23,42,0.16)] flex items-center justify-center text-sky-600 dark:text-sky-400 cursor-pointer active:scale-95 transition"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        )}

        <div className="flex flex-col bg-white/92 dark:bg-slate-900/92 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-700/80 rounded-2xl shadow-[0_8px_24px_rgba(15,23,42,0.16)] overflow-hidden">
          <button
            type="button"
            onClick={() => setZoomDeltaSignal(s => ({ seq: s.seq + 1, delta: 1.2 }))}
            aria-label="Zoom in"
            className="w-11 h-11 flex items-center justify-center text-slate-800 dark:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-800 border-b border-slate-200/80 dark:border-slate-800 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoomDeltaSignal(s => ({ seq: s.seq + 1, delta: -1.2 }))}
            aria-label="Zoom out"
            className="w-11 h-11 flex items-center justify-center text-slate-800 dark:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* PRIMARY NAVIGATION SHEET (Mobile Bottom Sheet / Desktop Left Floating Dock) */}
      <div
        className={`absolute z-20 ${
          isNavigating
            ? 'bottom-0 inset-x-0 sm:bottom-4 sm:left-4 sm:right-auto sm:w-[410px]'
            : 'bottom-0 inset-x-0 max-h-[60vh] sm:max-h-[calc(100%-2rem)] sm:top-4 sm:bottom-auto sm:left-4 sm:right-auto sm:w-[410px] flex flex-col'
        }`}
      >
        {isNavigating ? (
          /* ACTIVE NAVIGATION TELEMETRY COCKPIT */
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl rounded-t-[26px] sm:rounded-3xl shadow-[0_-10px_40px_rgba(15,23,42,0.22)] border-t sm:border border-slate-200/80 dark:border-slate-800 px-4 sm:px-5 pt-2.5 pb-5 sm:pb-4 space-y-2.5">
            <div className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto sm:hidden" />

            {/* Current Road Strip (Google Maps live road indicator while travelling) */}
            {activeStep && (
              <button
                type="button"
                onClick={() => setStepsOpen(v => !v)}
                className="w-full text-left px-3 py-2 rounded-xl bg-slate-100/90 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2 cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {activeStep.ref && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 dark:bg-sky-500 text-white text-[10px] font-bold shrink-0">
                      {activeStep.ref}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {activeStep.roadName || activeStep.ref || 'Current Road'}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                      {[
                        activeStep.roadType || 'Roadway',
                        activeStep.avgSpeedKmh ? `~${activeStep.avgSpeedKmh} km/h` : null,
                        ...formatRoadTags(activeStep.classes),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 whitespace-nowrap shrink-0">
                  {formatNavDistance(activeStep.distanceMeters)} on road
                </span>
              </button>
            )}

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStepsOpen(v => !v)}
                className="flex items-center gap-4 sm:gap-5 text-left cursor-pointer min-w-0"
              >
                <div>
                  <div className="text-xl font-bold tabular-nums text-slate-900 dark:text-white leading-tight">
                    {route
                      ? formatEtaClock(remainingTotals.seconds).replace(/\s*(AM|PM)/i, '')
                      : '--:--'}
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Arrival
                  </div>
                </div>
                <div>
                  <div className="text-xl font-bold tabular-nums text-slate-900 dark:text-white leading-tight">
                    {remainingTotals.seconds > 0
                      ? Math.max(1, Math.round(remainingTotals.seconds / 60))
                      : '--'}
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Min left
                  </div>
                </div>
                <div>
                  <div className="text-xl font-bold tabular-nums text-sky-600 dark:text-sky-400 leading-tight">
                    {remainingTotals.meters > 0
                      ? remainingTotals.meters < 1000
                        ? remainingTotals.meters
                        : (remainingTotals.meters / 1000).toFixed(1)
                      : '--'}
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {remainingTotals.meters > 0 && remainingTotals.meters < 1000 ? 'm left' : 'km left'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={handleStartTurnByTurn}
                className="min-h-[44px] px-5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer active:scale-95 transition whitespace-nowrap shrink-0"
              >
                End
              </button>
            </div>

            {/* Active Navigation Utility Strip */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setVoiceEnabled(v => !v)}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap ${
                  voiceEnabled
                    ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span>{voiceEnabled ? 'Voice On' : 'Muted'}</span>
              </button>

              <button
                type="button"
                onClick={() => setStepsOpen(v => !v)}
                className="ml-auto min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap"
              >
                <Route className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>Roads & Turns ({route?.steps?.slice(activeStepIdx).length || 0})</span>
                {stepsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              </button>
            </div>

            {stepsOpen && route && route.steps.length > 0 && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
                {route.roadSegments && route.roadSegments.length > 0 && (
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setBreakdownTab('roads')}
                      className={`min-h-[32px] rounded-md text-[11px] font-semibold cursor-pointer transition ${
                        breakdownTab === 'roads'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Roads ({route.roadSegments.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBreakdownTab('turns')}
                      className={`min-h-[32px] rounded-md text-[11px] font-semibold cursor-pointer transition ${
                        breakdownTab === 'turns'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Turns ({route.steps.slice(activeStepIdx).length})
                    </button>
                  </div>
                )}

                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {breakdownTab === 'roads' && route.roadSegments && route.roadSegments.length > 0
                    ? route.roadSegments.map((seg, sIdx) => {
                        const tags = formatRoadTags(seg.classes)
                        return (
                          <button
                            key={seg.id}
                            type="button"
                            onClick={() =>
                              setFocusCoordSignal({ lat: seg.lat, lng: seg.lng, seq: Date.now() })
                            }
                            className="w-full text-left flex items-start justify-between gap-2.5 py-2.5 px-1 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-lg cursor-pointer transition-colors"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span className="mt-0.5 w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                                {sIdx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {seg.ref && (
                                    <span className="px-1.5 py-0.5 rounded bg-slate-900 dark:bg-sky-500 text-white text-[10px] font-bold shrink-0">
                                      {seg.ref}
                                    </span>
                                  )}
                                  <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                    {seg.name}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate mt-0.5">
                                  {[
                                    seg.roadType,
                                    formatNavDuration(seg.durationSeconds),
                                    seg.avgSpeedKmh ? `~${seg.avgSpeedKmh} km/h` : null,
                                    ...tags,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              </div>
                            </div>
                            <span className="text-[11px] font-bold tabular-nums text-sky-600 dark:text-sky-400 shrink-0 mt-0.5">
                              {formatNavDistance(seg.distanceMeters)}
                            </span>
                          </button>
                        )
                      })
                    : route.steps.slice(activeStepIdx).map((st, idx) => {
                        const StepIcon = getManeuverIcon(st.maneuver, st.modifier)
                        const realIdx = activeStepIdx + idx
                        const tags = formatRoadTags(st.classes)
                        return (
                          <button
                            key={`${realIdx}-${st.instruction}`}
                            type="button"
                            onClick={() => {
                              setActiveStepIdx(realIdx)
                              setFocusCoordSignal({
                                lat: st.midpoint?.[0] ?? st.location[0],
                                lng: st.midpoint?.[1] ?? st.location[1],
                                seq: Date.now(),
                              })
                            }}
                            className="w-full text-left flex items-start justify-between gap-2.5 py-2.5 px-1 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-lg cursor-pointer transition-colors"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <StepIcon className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                                  {st.instruction}
                                </div>
                                {(st.ref || st.roadName || st.roadType) && (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                    {[
                                      st.ref,
                                      st.roadName,
                                      st.roadType,
                                      st.avgSpeedKmh ? `~${st.avgSpeedKmh} km/h` : null,
                                      ...tags,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </div>
                                )}
                              </div>
                            </div>
                            <span className="text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400 shrink-0 mt-0.5">
                              {formatNavDistance(st.distanceMeters)}
                            </span>
                          </button>
                        )
                      })}
                </div>
              </div>
            )}
          </div>
        ) : directionsOpen && destPoint ? (
          /* DIRECTIONS & MULTI-STOP PLANNING DOCK */
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl rounded-t-[26px] sm:rounded-3xl shadow-[0_-10px_40px_rgba(15,23,42,0.2)] border-t sm:border border-slate-200/80 dark:border-slate-800 px-4 pt-2.5 pb-5 sm:p-4 space-y-3 overflow-y-auto">
            <div className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto sm:hidden" />

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {standalone && onBack && (
                  <button
                    type="button"
                    onClick={onBack}
                    aria-label="Back to Trips"
                    className="hidden sm:flex min-w-[36px] min-h-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 items-center justify-center cursor-pointer transition-colors shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <div className="min-w-0">
                  <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
                    {activeTripTitle || 'Directions'}
                  </h2>
                  {activeTripTitle && intermediateStops.length > 0 && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {waypoints.length} stops · Multi-leg route
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearAll}
                aria-label="Clear route"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Segmented Mode Selector */}
            <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
              {(
                [
                  { id: 'DRIVING', label: 'Drive', Icon: Car },
                  { id: 'TWO_WHEELER', label: '2-Wheeler', Icon: Bike },
                  { id: 'WALKING', label: 'Walk', Icon: Footprints },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = travelMode === id
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTravelMode(id)}
                    className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>

            {/* Grouped From / To Route Editor */}
            <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl px-3 py-1.5 flex items-center gap-2">
              <div className="flex-1 min-w-0 divide-y divide-slate-200/80 dark:divide-slate-700/80">
                {/* FROM */}
                <div className="relative flex items-center gap-2.5 py-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500 ring-4 ring-sky-500/20 shrink-0" />
                  <input
                    ref={originInputRef}
                    type="text"
                    value={originFocused ? originQuery : originQuery || originPoint?.name || ''}
                    onFocus={() => setOriginFocused(true)}
                    onBlur={() => setTimeout(() => setOriginFocused(false), 180)}
                    onChange={e => setOriginQuery(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        handleSubmitOriginQuery()
                      }
                    }}
                    placeholder="Starting point"
                    className={`w-full bg-transparent text-sm font-medium placeholder:text-slate-400 focus:outline-none pr-6 ${
                      originPoint?.id === 'my-location' && !originFocused
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => requestLiveGps(false, true)}
                    aria-label="Use My Location"
                    title="Use current GPS"
                    className="text-sky-600 dark:text-sky-400 p-1 shrink-0 cursor-pointer"
                  >
                    <Navigation className="w-3.5 h-3.5" fill="currentColor" />
                  </button>

                  {originFocused && (originResults.length > 0 || searchingOrigin) && (
                    <div className="absolute left-0 right-0 top-full mt-2 z-40 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden max-h-48 overflow-y-auto">
                      {searchingOrigin && originResults.length === 0 ? (
                        <div className="p-3 text-xs text-slate-500">Searching...</div>
                      ) : (
                        originResults.map(res => (
                          <button
                            key={res.id}
                            type="button"
                            onMouseDown={e => {
                              e.preventDefault()
                              handleSelectOrigin(res)
                            }}
                            className="w-full text-left px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 border-b last:border-b-0 border-slate-100 dark:border-slate-800 flex items-center gap-2.5 cursor-pointer"
                          >
                            <MapPin className="w-4 h-4 text-sky-500 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {res.name}
                              </div>
                              {res.subtitle && (
                                <div className="text-xs text-slate-500 truncate">{res.subtitle}</div>
                              )}
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* TO */}
                <div className="relative flex items-center gap-2.5 py-2">
                  <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0 -ml-0.5" />
                  <input
                    type="text"
                    value={destFocused ? destQuery : destQuery || destPoint?.name || ''}
                    onFocus={() => setDestFocused(true)}
                    onBlur={() => setTimeout(() => setDestFocused(false), 180)}
                    onChange={e => setDestQuery(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        handleSubmitDestQuery()
                      }
                    }}
                    placeholder="Destination"
                    className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                  />

                  {destFocused && (destResults.length > 0 || searchingDest) && (
                    <div className="absolute left-0 right-0 top-full mt-2 z-40 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden max-h-48 overflow-y-auto">
                      {searchingDest && destResults.length === 0 ? (
                        <div className="p-3 text-xs text-slate-500">Searching...</div>
                      ) : (
                        destResults.map(res => (
                          <button
                            key={res.id}
                            type="button"
                            onMouseDown={e => {
                              e.preventDefault()
                              handleSelectDestination(res)
                            }}
                            className="w-full text-left px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 border-b last:border-b-0 border-slate-100 dark:border-slate-800 flex items-center gap-2.5 cursor-pointer"
                          >
                            <MapPin className="w-4 h-4 text-rose-500 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {res.name}
                              </div>
                              {res.subtitle && (
                                <div className="text-xs text-slate-500 truncate">{res.subtitle}</div>
                              )}
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={handleSwapEndpoints}
                aria-label="Swap start and destination"
                className="min-w-[36px] min-h-[36px] rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <ArrowUpDown className="w-4 h-4" />
              </button>
            </div>

            {/* Intermediate Multi-Stop Timeline Toggle */}
            {intermediateStops.length > 0 && (
              <div className="border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setStopsExpanded(v => !v)}
                  className="w-full min-h-[40px] px-3.5 py-2 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Route className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                    <span>{intermediateStops.length} En-route Stops</span>
                  </span>
                  {stopsExpanded ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </button>
                {stopsExpanded && (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-36 overflow-y-auto px-3 py-1 bg-white dark:bg-slate-900">
                    {intermediateStops.map((st, idx) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() =>
                          setFocusCoordSignal({ lat: st.lat, lng: st.lng, seq: Date.now() })
                        }
                        className="w-full text-left py-2 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg px-1 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-slate-700 text-white text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                            {idx + 2}
                          </span>
                          <span className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                            {st.name}
                          </span>
                        </div>
                        {st.day && (
                          <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                            Day {st.day}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Route Summary & Launch Controls */}
            {originPoint ? (
              <div className="bg-slate-900 dark:bg-slate-800 text-white rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xl font-bold tracking-tight tabular-nums leading-tight">
                      {route && route.distanceMeters > 0
                        ? `${route.isPreliminary ? '~' : ''}${formatNavDuration(route.durationSeconds)}`
                        : 'Calculating...'}
                    </div>
                    <div className="text-xs text-slate-300 tabular-nums truncate mt-0.5">
                      {route && route.distanceMeters > 0
                        ? `${route.isPreliminary ? '~' : ''}${formatNavDistance(route.distanceMeters)} · Arrive ${formatEtaClock(route.durationSeconds)}${route.isAirOrLongHaul ? ' · Air corridor' : route.isPreliminary ? ' · Loading road route...' : ''}`
                        : `${originPoint.name} → ${destPoint.name}`}
                    </div>
                    {!route?.isPreliminary && route?.majorRoads && route.majorRoads.length > 0 && (
                      <div className="flex items-center gap-1.5 text-xs font-medium text-sky-300 truncate mt-1.5">
                        <Route className="w-3.5 h-3.5 shrink-0 text-sky-400" />
                        <span className="truncate">Via {route.majorRoads.slice(0, 3).join(' · ')}</span>
                      </div>
                    )}
                    {!route?.isPreliminary && route?.advisories && (
                      route.advisories.hasTolls ||
                      route.advisories.hasHighways ||
                      route.advisories.hasFerries ||
                      route.advisories.hasTunnels ||
                      route.advisories.hasUnpaved
                    ) && (
                      <div className="text-[11px] text-amber-300/95 truncate mt-1">
                        {[
                          route.advisories.hasTolls ? 'Includes toll roads' : null,
                          route.advisories.hasHighways ? 'Highways' : null,
                          route.advisories.hasTunnels ? 'Tunnels' : null,
                          route.advisories.hasFerries ? 'Includes ferry' : null,
                          route.advisories.hasUnpaved ? 'Unpaved sections' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setStepsOpen(v => !v)}
                    aria-label="Toggle road breakdown"
                    className="min-h-[38px] px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors shrink-0 whitespace-nowrap"
                  >
                    <span>
                      {route && !route.isPreliminary && (route.roadSegments?.length || route.steps.length)
                        ? `${route.roadSegments?.length || route.steps.length} roads`
                        : 'Roads'}
                    </span>
                    {stepsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleStartTurnByTurn}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold cursor-pointer active:scale-[0.98] transition flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Navigation className="w-4 h-4" />
                  <span>Start GO</span>
                </button>
              </div>
            ) : (
              <div className="bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    {gpsStatus === 'denied'
                      ? 'Current location needed for route'
                      : 'Detecting your current location...'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    {gpsStatus === 'denied'
                      ? 'Allow GPS access or type a starting point above.'
                      : 'Calculating route once your GPS position locks.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => requestLiveGps(true, true)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>{gpsStatus === 'denied' ? 'Use GPS' : 'Retry GPS'}</span>
                </button>
              </div>
            )}

            {/* GOOGLE MAPS-STYLE ROAD-BY-ROAD & TURN-BY-TURN BREAKDOWN */}
            {stepsOpen && originPoint && route && !route.isPreliminary && (route.roadSegments?.length || route.steps.length > 0) && (
              <div className="border-t border-slate-100 dark:border-slate-800 pt-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 flex-1">
                    <button
                      type="button"
                      onClick={() => setBreakdownTab('roads')}
                      className={`min-h-[32px] px-2 rounded-md text-[11px] font-semibold cursor-pointer transition whitespace-nowrap ${
                        breakdownTab === 'roads'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Roads ({route.roadSegments?.length || 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBreakdownTab('turns')}
                      className={`min-h-[32px] px-2 rounded-md text-[11px] font-semibold cursor-pointer transition whitespace-nowrap ${
                        breakdownTab === 'turns'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Turns ({route.steps.length})
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                    Tap road to locate
                  </span>
                </div>

                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 pr-0.5">
                  {breakdownTab === 'roads' && route.roadSegments && route.roadSegments.length > 0
                    ? route.roadSegments.map((seg, sIdx) => {
                        const tags = formatRoadTags(seg.classes)
                        return (
                          <button
                            key={seg.id}
                            type="button"
                            onClick={() =>
                              setFocusCoordSignal({
                                lat: seg.lat,
                                lng: seg.lng,
                                seq: Date.now(),
                              })
                            }
                            className="w-full text-left flex items-start justify-between gap-2.5 py-2.5 px-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-lg cursor-pointer transition-colors"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span className="mt-0.5 w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                                {sIdx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {seg.ref && (
                                    <span className="px-1.5 py-0.5 rounded bg-slate-900 dark:bg-sky-500 text-white text-[10px] font-bold shrink-0">
                                      {seg.ref}
                                    </span>
                                  )}
                                  <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                    {seg.name}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate mt-0.5">
                                  {[
                                    seg.roadType,
                                    formatNavDuration(seg.durationSeconds),
                                    seg.avgSpeedKmh ? `~${seg.avgSpeedKmh} km/h` : null,
                                    ...tags,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                                {(seg.exits || seg.destinations) && (
                                  <div className="text-[11px] text-sky-600 dark:text-sky-400 truncate mt-0.5">
                                    {[
                                      seg.exits ? `Exit ${seg.exits}` : null,
                                      seg.destinations ? `Towards ${seg.destinations}` : null,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </div>
                                )}
                              </div>
                            </div>
                            <span className="text-[11px] font-bold tabular-nums text-sky-600 dark:text-sky-400 shrink-0 mt-0.5">
                              {formatNavDistance(seg.distanceMeters)}
                            </span>
                          </button>
                        )
                      })
                    : route.steps.map((st, idx) => {
                        const StepIcon = getManeuverIcon(st.maneuver, st.modifier)
                        const tags = formatRoadTags(st.classes)
                        return (
                          <button
                            key={`${idx}-${st.instruction}`}
                            type="button"
                            onClick={() =>
                              setFocusCoordSignal({
                                lat: st.midpoint?.[0] ?? st.location[0],
                                lng: st.midpoint?.[1] ?? st.location[1],
                                seq: Date.now(),
                              })
                            }
                            className="w-full text-left flex items-start justify-between gap-2.5 py-2.5 px-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-lg cursor-pointer transition-colors"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <StepIcon className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                                  {st.instruction}
                                </div>
                                {(st.ref || st.roadName || st.roadType || st.destinations || st.exits) && (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                    {[
                                      st.ref,
                                      st.roadName,
                                      st.roadType,
                                      st.avgSpeedKmh ? `~${st.avgSpeedKmh} km/h` : null,
                                      st.exits ? `Exit ${st.exits}` : null,
                                      st.destinations ? `Towards ${st.destinations}` : null,
                                      ...tags,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </div>
                                )}
                              </div>
                            </div>
                            <span className="text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400 shrink-0 mt-0.5">
                              {formatNavDistance(st.distanceMeters)}
                            </span>
                          </button>
                        )
                      })}
                </div>
              </div>
            )}
          </div>
        ) : destPoint ? (
          /* SELECTED PLACE CARD */
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl rounded-t-[26px] sm:rounded-3xl shadow-[0_-10px_40px_rgba(15,23,42,0.2)] border-t sm:border border-slate-200/80 dark:border-slate-800 px-4 pt-2.5 pb-5 sm:p-5 space-y-3.5">
            <div className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto sm:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                {standalone && onBack && (
                  <button
                    type="button"
                    onClick={onBack}
                    aria-label="Back"
                    className="hidden sm:flex min-w-[36px] min-h-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 items-center justify-center cursor-pointer transition-colors shrink-0 mt-0.5"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <div className="min-w-0">
                  <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
                    {destPoint.name}
                  </h2>
                  {(destPoint.subtitle || (approxStraightKm !== null && approxStraightKm > 0.2)) && (
                    <div className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {destPoint.subtitle || ''}
                      {approxStraightKm !== null && approxStraightKm > 0.2
                        ? `${destPoint.subtitle ? ' · ' : ''}${Math.round(approxStraightKm).toLocaleString()} km from you`
                        : ''}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearAll}
                aria-label="Close place details"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleOpenDirections}
                className="flex-1 min-h-[46px] px-4 rounded-xl bg-slate-900 hover:bg-black dark:bg-sky-500 dark:hover:bg-sky-600 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99] transition whitespace-nowrap"
              >
                <Car className="w-4 h-4 shrink-0" />
                <span>Directions</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setFocusCoordSignal({ lat: destPoint.lat, lng: destPoint.lng, seq: Date.now() })
                }
                aria-label="Center map on place"
                title="Focus on map"
                className="min-w-[46px] min-h-[46px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors shrink-0"
              >
                <Maximize2 className="w-4 h-4 shrink-0" />
                <span>Focus</span>
              </button>
            </div>
          </div>
        ) : (
          /* EXPLORE, NEARBY DISCOVERY & SAVED ROUTES HUB */
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl rounded-t-[26px] sm:rounded-3xl shadow-[0_-10px_40px_rgba(15,23,42,0.18)] border-t sm:border border-slate-200/80 dark:border-slate-800 px-4 pt-2.5 pb-5 sm:p-4 space-y-3 overflow-y-auto">
            <div className="w-9 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto sm:hidden" />

            {/* Desktop Header inside Dock */}
            {standalone && onBack && (
              <div className="hidden sm:flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={onBack}
                    aria-label="Back to Trips"
                    className="min-w-[36px] min-h-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer transition-colors shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <span className="text-sm font-bold text-slate-900 dark:text-white tracking-tight truncate">
                    Maps Navigation
                  </span>
                </div>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Tap map to drop pin
                </span>
              </div>
            )}

            {/* Current GPS Location Strip */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Navigation
                  className={`w-3.5 h-3.5 shrink-0 ${
                    userLocation ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'
                  }`}
                  fill={userLocation ? 'currentColor' : 'none'}
                />
                <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                  {userLocation
                    ? `Current location${userLocationLabel ? ` · ${userLocationLabel}` : ''}`
                    : gpsStatus === 'denied'
                      ? 'Enable GPS to auto-route from here'
                      : 'Detecting your current location...'}
                </span>
              </div>
              {userLocation ? (
                <button
                  type="button"
                  onClick={() => setRecenterUserSignal(s => s + 1)}
                  className="text-sky-600 dark:text-sky-400 hover:underline font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Recenter
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => requestLiveGps(true, false)}
                  className="text-sky-600 dark:text-sky-400 hover:underline font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {gpsStatus === 'denied' ? 'Allow GPS' : 'Locate'}
                </button>
              )}
            </div>

            {/* Search Dropdown Results (Mobile renders above input; Desktop renders below via order) */}
            {destFocused && (destResults.length > 0 || searchingDest) && (
              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border-b border-slate-100 dark:border-slate-800">
                {searchingDest && destResults.length === 0 ? (
                  <div className="py-3 text-xs text-slate-500">Searching places...</div>
                ) : (
                  destResults.map(res => (
                    <button
                      key={res.id}
                      type="button"
                      onMouseDown={e => {
                        e.preventDefault()
                        handleSelectDestination(res)
                      }}
                      className="w-full text-left py-2.5 px-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-xl flex items-center gap-3 cursor-pointer transition-colors"
                    >
                      <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {res.name}
                        </div>
                        {res.subtitle && (
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {res.subtitle}
                          </div>
                        )}
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}

            {/* Search Input */}
            <div className="relative flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 border border-transparent focus-within:border-sky-500/60 focus-within:bg-white dark:focus-within:bg-slate-950 h-11 px-3 transition-colors">
              <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 pointer-events-none" />
              <input
                type="text"
                value={destQuery}
                onFocus={() => {
                  setDestFocused(true)
                  setLayerMenuOpen(false)
                }}
                onBlur={() => setTimeout(() => setDestFocused(false), 180)}
                onChange={e => setDestQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleSubmitDestQuery()
                  }
                }}
                placeholder="Search destination, pass, or landmark"
                className="w-full bg-transparent pl-2.5 pr-7 text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none"
              />
              {destQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setDestQuery('')
                    setDestResults([])
                  }}
                  aria-label="Clear search"
                  className="w-6 h-6 rounded-full bg-slate-300/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Live Nearby Discovery Controls */}
            <div className="grid grid-cols-4 gap-1.5">
              {NEARBY_CATEGORIES.map(({ id, label, query, Icon }) => {
                const active = nearbyCategory === id
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleNearbyCategory(id, query)}
                    className={`min-h-[44px] px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-slate-900 dark:bg-sky-500 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>

            {/* Nearby Results List */}
            {nearbyCategory && (
              <div className="border-t border-slate-100 dark:border-slate-800 pt-2 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {searchingNearby ? 'Scanning nearby area...' : 'Nearby Places'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setNearbyCategory(null)
                      setNearbyResults([])
                    }}
                    className="text-slate-500 hover:text-slate-900 dark:hover:text-white font-medium cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
                {nearbyResults.length > 0 && (
                  <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {nearbyResults.map(item => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectDestination(item)}
                        className="w-full text-left py-2 px-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded-lg flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {item.name}
                          </div>
                          {item.subtitle && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                              {item.subtitle}
                            </div>
                          )}
                        </div>
                        <Navigation className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Quick Launch: Your Trips & Curated Scenic Corridors */}
            {!nearbyCategory && !destFocused && savedTrips.length > 0 && (
              <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  {userTripsList.length > 0 ? (
                    <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setTripDrawerTab('yours')}
                        className={`min-h-[34px] px-2.5 rounded-md text-[11px] font-semibold cursor-pointer transition whitespace-nowrap ${
                          tripDrawerTab === 'yours'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        My Trips
                      </button>
                      <button
                        type="button"
                        onClick={() => setTripDrawerTab('scenic')}
                        className={`min-h-[34px] px-2.5 rounded-md text-[11px] font-semibold cursor-pointer transition whitespace-nowrap ${
                          tripDrawerTab === 'scenic'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        Scenic Routes
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Featured Scenic Routes
                    </span>
                  )}
                  <span className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                    Tap to load
                  </span>
                </div>

                <div className="flex sm:flex-col gap-2 overflow-x-auto sm:overflow-y-auto sm:max-h-48 pb-0.5 sm:pb-0 no-scrollbar">
                  {(tripDrawerTab === 'yours' && userTripsList.length > 0
                    ? userTripsList
                    : scenicRoutesList
                  )
                    .slice(0, 6)
                    .map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectSavedTrip(opt)}
                        className="min-w-[205px] sm:min-w-0 sm:w-full text-left p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/70 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2.5 cursor-pointer transition-colors shrink-0"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {opt.title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums mt-0.5">
                            {opt.badge} · {opt.subtitle}
                          </div>
                        </div>
                        <Route className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
