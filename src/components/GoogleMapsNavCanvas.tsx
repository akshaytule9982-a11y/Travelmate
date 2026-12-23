import { useCallback, useEffect, useRef, useState } from 'react'
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps'
import {
  ComputedRoute,
  MapLayerMode,
  NavPoint,
  NavStep,
  TravelMode,
  fetchOsrmRoute,
} from '../lib/navigationRouting'

interface GoogleMapsNavCanvasProps {
  apiKey: string
  waypoints: NavPoint[]
  userLocation: { lat: number; lng: number; heading?: number | null } | null
  travelMode: TravelMode
  layer: MapLayerMode
  is3D: boolean
  isNavigating: boolean
  fitBoundsSignal: number
  recenterUserSignal: number
  zoomDeltaSignal: { seq: number; delta: number }
  onSelectStop?: (stop: NavPoint) => void
  onRouteComputed?: (route: ComputedRoute) => void
  onFallbackRequested?: (reason: string) => void
}

function AuthStatusGuard({ onFallbackRequested }: { onFallbackRequested?: (reason: string) => void }) {
  const status = useApiLoadingStatus()

  useEffect(() => {
    if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
      onFallbackRequested?.('Google Maps authorization unavailable')
    }
  }, [status, onFallbackRequested])

  useEffect(() => {
    const prevHandler = (window as any).gm_authFailure
    ;(window as any).gm_authFailure = () => {
      onFallbackRequested?.('Google Maps API key authentication failed')
      if (typeof prevHandler === 'function') prevHandler()
    }
    return () => {
      ;(window as any).gm_authFailure = prevHandler
    }
  }, [onFallbackRequested])

  return null
}

function StopMarkerWithInfo({
  stop,
  index,
  total,
  onSelectStop,
}: {
  stop: NavPoint
  index: number
  total: number
  onSelectStop?: (stop: NavPoint) => void
}) {
  const [markerRef, marker] = useAdvancedMarkerRef()
  const [open, setOpen] = useState(false)

  const isFirst = index === 0
  const isLast = index === total - 1
  const bg = isFirst ? '#10B981' : isLast ? '#EA4335' : '#1A73E8'
  const border = isFirst ? '#047857' : isLast ? '#B91C1C' : '#0D47A1'

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: stop.lat, lng: stop.lng }}
        title={stop.name}
        onClick={() => setOpen(true)}
      >
        <Pin background={bg} borderColor={border} glyphColor="#FFFFFF" scale={isLast ? 1.15 : 1}>
          {`${index + 1}`}
        </Pin>
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} maxWidth={230} onCloseClick={() => setOpen(false)}>
          <div className="p-1 font-sans">
            <div className="font-bold text-sm text-slate-900">{stop.name}</div>
            {stop.subtitle && <div className="text-xs text-slate-500 mt-0.5">{stop.subtitle}</div>}
            <div className="text-[11px] text-slate-500 mt-1">
              {stop.day ? `Day ${stop.day}` : `Stop ${index + 1}`}
              {stop.km ? ` • ${stop.km} km` : ''}
            </div>
            {onSelectStop && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  onSelectStop(stop)
                }}
                className="mt-2 w-full px-2.5 py-1.5 rounded-lg bg-[#1A73E8] text-white text-xs font-semibold cursor-pointer"
              >
                Navigate to stop
              </button>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  )
}

interface GooglePolylineInstance {
  setOptions: (opts: Record<string, unknown>) => void
  setMap: (map: unknown) => void
}

function GoogleRouteAndCameraController({
  waypoints,
  userLocation,
  travelMode,
  is3D,
  isNavigating,
  fitBoundsSignal,
  recenterUserSignal,
  zoomDeltaSignal,
  onRouteComputed,
}: {
  waypoints: NavPoint[]
  userLocation: { lat: number; lng: number; heading?: number | null } | null
  travelMode: TravelMode
  is3D: boolean
  isNavigating: boolean
  fitBoundsSignal: number
  recenterUserSignal: number
  zoomDeltaSignal: { seq: number; delta: number }
  onRouteComputed?: (route: ComputedRoute) => void
}) {
  const map = useMap()
  const routesLib = useMapsLibrary('routes')
  const coreLib = useMapsLibrary('core')
  const mapsLib = useMapsLibrary('maps')
  const polylinesRef = useRef<GooglePolylineInstance[]>([])
  const lastRecenterSignalRef = useRef(0)

  // Apply 3D tilt when requested
  useEffect(() => {
    if (!map) return
    try {
      map.setTilt(is3D || isNavigating ? 45 : 0)
    } catch {}
  }, [map, is3D, isNavigating])

  // Recenter to user GPS when explicitly requested or during live guidance
  useEffect(() => {
    if (!map || !userLocation) return
    const explicitRecenter = recenterUserSignal > lastRecenterSignalRef.current
    if (explicitRecenter) {
      lastRecenterSignalRef.current = recenterUserSignal
    }
    if (explicitRecenter || isNavigating) {
      map.panTo({ lat: userLocation.lat, lng: userLocation.lng })
      if (isNavigating && (map.getZoom() || 10) < 15) {
        map.setZoom(16)
      } else if (explicitRecenter) {
        map.setZoom(15)
      }
      if (typeof userLocation.heading === 'number' && Number.isFinite(userLocation.heading) && isNavigating) {
        try {
          map.setHeading(userLocation.heading)
        } catch {}
      }
    }
  }, [map, userLocation, recenterUserSignal, isNavigating])

  // Fit bounds when trip or fit signal changes
  useEffect(() => {
    if (!map || !coreLib || isNavigating) return
    if (waypoints.length === 0) {
      if (userLocation && fitBoundsSignal > 1) {
        map.panTo({ lat: userLocation.lat, lng: userLocation.lng })
        map.setZoom(13)
      }
      return
    }
    if (waypoints.length === 1) {
      map.panTo({ lat: waypoints[0].lat, lng: waypoints[0].lng })
      map.setZoom(13)
      return
    }
    const bounds = new coreLib.LatLngBounds()
    waypoints.forEach(w => bounds.extend({ lat: w.lat, lng: w.lng }))
    map.fitBounds(bounds, 64)
  }, [map, coreLib, waypoints, fitBoundsSignal, isNavigating])

  // Handle zoom +/- buttons
  useEffect(() => {
    if (!map || zoomDeltaSignal.seq === 0) return
    const current = map.getZoom() || 11
    map.setZoom(Math.max(2, Math.min(20, current + zoomDeltaSignal.delta)))
  }, [map, zoomDeltaSignal])

  // Compute Routes using modern Routes API JS SDK wrapper
  useEffect(() => {
    if (!map) return

    if (waypoints.length < 2) {
      polylinesRef.current.forEach(p => p.setMap(null))
      polylinesRef.current = []
      onRouteComputed?.({
        distanceMeters: 0,
        durationSeconds: 0,
        geometry: waypoints[0] ? [[waypoints[0].lat, waypoints[0].lng]] : [],
        steps: [],
        source: 'google',
      })
      return
    }

    let cancelled = false
    polylinesRef.current.forEach(p => p.setMap(null))
    polylinesRef.current = []

    const compute = async () => {
      if (routesLib && (routesLib.Route as any)?.computeRoutes) {
        try {
          const origin = waypoints[0]
          const destination = waypoints[waypoints.length - 1]
          const intermediates = waypoints
            .slice(1, -1)
            .slice(0, 12)
            .map(w => ({ location: { lat: w.lat, lng: w.lng } }))

          const request: Record<string, unknown> = {
            origin: { lat: origin.lat, lng: origin.lng },
            destination: { lat: destination.lat, lng: destination.lng },
            travelMode,
            fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
          }
          if (intermediates.length > 0) {
            request.intermediates = intermediates
          }

          const { routes } = await (routesLib.Route as any).computeRoutes(request)
          if (cancelled) return

          if (routes && routes.length > 0) {
            const primaryRoute = routes[0]
            const newPolylines: GooglePolylineInstance[] = primaryRoute.createPolylines()
            newPolylines.forEach(polyline => {
              polyline.setOptions({
                strokeColor: '#1A73E8',
                strokeOpacity: 0.94,
                strokeWeight: 6,
              })
              polyline.setMap(map)
            })
            polylinesRef.current = newPolylines

            if (primaryRoute.viewport && !isNavigating) {
              map.fitBounds(primaryRoute.viewport, 64)
            }

            const steps: NavStep[] = []
            const geometry: [number, number][] = []
            if (Array.isArray(primaryRoute.path)) {
              primaryRoute.path.forEach((pt: any) => {
                const lat = typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat)
                const lng = typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng)
                if (Number.isFinite(lat) && Number.isFinite(lng)) {
                  geometry.push([lat, lng])
                }
              })
            }

            if (Array.isArray(primaryRoute.legs)) {
              primaryRoute.legs.forEach((leg: any) => {
                if (!Array.isArray(leg.steps)) return
                leg.steps.forEach((s: any) => {
                  const startLoc = s.startLocation
                  const lat = startLoc
                    ? typeof startLoc.lat === 'function'
                      ? startLoc.lat()
                      : Number(startLoc.lat)
                    : waypoints[0].lat
                  const lng = startLoc
                    ? typeof startLoc.lng === 'function'
                      ? startLoc.lng()
                      : Number(startLoc.lng)
                    : waypoints[0].lng

                  steps.push({
                    instruction:
                      String(s.instructions || s.navigationInstruction?.instructions || '').trim() ||
                      'Continue along route',
                    distanceMeters: Math.round(Number(s.distanceMeters) || 0),
                    durationSeconds: Math.max(
                      1,
                      Math.round((Number(s.durationMillis) || 60000) / 1000)
                    ),
                    maneuver: String(s.maneuver || '').toLowerCase(),
                    location: [lat, lng],
                  })
                })
              })
            }

            onRouteComputed?.({
              distanceMeters: Math.round(Number(primaryRoute.distanceMeters) || 0),
              durationSeconds: Math.max(
                60,
                Math.round((Number(primaryRoute.durationMillis) || 60000) / 1000)
              ),
              geometry: geometry.length > 1 ? geometry : waypoints.map(w => [w.lat, w.lng]),
              steps,
              source: 'google',
            })
            return
          }
        } catch {
          // Intercontinental or unsupported road mode falls through to fallback polyline below
        }
      }

      // Clean fallback polyline if Google Routes cannot route overland (e.g. flights/island legs)
      const fallbackRoute = await fetchOsrmRoute(waypoints, travelMode)
      if (cancelled) return

      const path = (
        fallbackRoute.geometry.length > 1
          ? fallbackRoute.geometry
          : waypoints.map(w => [w.lat, w.lng])
      ).map(([lat, lng]) => ({ lat, lng }))

      if (mapsLib?.Polyline) {
        const poly = new mapsLib.Polyline({
          path,
          strokeColor: '#1A73E8',
          strokeOpacity: fallbackRoute.isAirOrLongHaul ? 0.72 : 0.92,
          strokeWeight: 5,
        })
        poly.setMap(map)
        polylinesRef.current = [poly]
      }
      onRouteComputed?.(fallbackRoute)
    }

    compute()

    return () => {
      cancelled = true
      polylinesRef.current.forEach(p => p.setMap(null))
      polylinesRef.current = []
    }
  }, [map, routesLib, mapsLib, waypoints, travelMode])

  return null
}

export default function GoogleMapsNavCanvas({
  apiKey,
  waypoints,
  userLocation,
  travelMode,
  layer,
  is3D,
  isNavigating,
  fitBoundsSignal,
  recenterUserSignal,
  zoomDeltaSignal,
  onSelectStop,
  onRouteComputed,
  onFallbackRequested,
}: GoogleMapsNavCanvasProps) {
  const defaultCenter = waypoints[0]
    ? { lat: waypoints[0].lat, lng: waypoints[0].lng }
    : { lat: 18.5204, lng: 73.8567 }

  const handleTilesError = useCallback(() => {
    onFallbackRequested?.('Google Maps failed to initialize')
  }, [onFallbackRequested])

  return (
    <div className="w-full h-full min-h-[460px]" onError={handleTilesError}>
      <APIProvider apiKey={apiKey} libraries={['marker', 'routes']}>
        <AuthStatusGuard onFallbackRequested={onFallbackRequested} />
        <GoogleMap
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          defaultCenter={defaultCenter}
          defaultZoom={waypoints.length > 1 ? 7 : 12}
          gestureHandling="greedy"
          disableDefaultUI={true}
          mapTypeId={
            layer === 'satellite' ? 'hybrid' : layer === 'terrain' ? 'terrain' : 'roadmap'
          }
          style={{ width: '100%', height: '100%' }}
        >
          {waypoints.map((stop, idx) => (
            <StopMarkerWithInfo
              key={stop.id}
              stop={stop}
              index={idx}
              total={waypoints.length}
              onSelectStop={onSelectStop}
            />
          ))}

          {userLocation && (
            <AdvancedMarker
              position={{ lat: userLocation.lat, lng: userLocation.lng }}
              title="Your Location"
            >
              <div className="relative flex items-center justify-center w-8 h-8">
                <span className="absolute w-7 h-7 rounded-full bg-[#0A84FF]/22" />
                <span className="relative w-4 h-4 rounded-full bg-[#0A84FF] border-[3px] border-white shadow-md" />
              </div>
            </AdvancedMarker>
          )}

          <GoogleRouteAndCameraController
            waypoints={waypoints}
            userLocation={userLocation}
            travelMode={travelMode}
            is3D={is3D}
            isNavigating={isNavigating}
            fitBoundsSignal={fitBoundsSignal}
            recenterUserSignal={recenterUserSignal}
            zoomDeltaSignal={zoomDeltaSignal}
            onRouteComputed={onRouteComputed}
          />
        </GoogleMap>
      </APIProvider>
    </div>
  )
}
