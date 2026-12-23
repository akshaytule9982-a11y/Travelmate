import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { Download, MapPin, Plus, Trash2, Upload } from 'lucide-react'
import { askTravelAI } from '../hooks/useTravelAI'
import { isPermissionGranted, runWithMediaPermission } from '../lib/permissions'

export interface VideoStop {
  name: string
  lat: number
  lng: number
  day: number
  km: number
  image?: string
  caption?: string
}

interface VideoSettings {
  vehicle: 'car' | 'bike' | 'suv' | 'train' | 'flight' | 'bus'
  aspect: '9:16' | '16:9'
  durationSec: 10 | 18 | 28
  routeColor: string
  handle: string
  showHandle: boolean
  showKmBadge: boolean
}

const VEHICLE_OPTIONS: { id: VideoSettings['vehicle']; emoji: string; label: string }[] = [
  { id: 'car', emoji: '🚗', label: 'Car' },
  { id: 'bike', emoji: '🏍️', label: 'Bike' },
  { id: 'suv', emoji: '🚙', label: 'SUV' },
  { id: 'train', emoji: '🚆', label: 'Train' },
  { id: 'flight', emoji: '✈️', label: 'Flight' },
  { id: 'bus', emoji: '🚌', label: 'Bus' }
]

const ROUTE_COLORS = [
  { color: '#DC2626', label: 'Classic Red' },
  { color: '#0072FF', label: 'TravelMate Blue' },
  { color: '#059669', label: 'Emerald' },
  { color: '#D97706', label: 'Amber Gold' }
]

// Free, zero-API-key fallback raster style (Esri World Street Map) if OpenFreeMap ever fails
const ESRI_FALLBACK_STYLE: any = {
  version: 8,
  sources: {
    'esri-street': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
      ],
      tileSize: 256
    }
  },
  layers: [
    {
      id: 'esri-street-layer',
      type: 'raster',
      source: 'esri-street',
      minzoom: 0,
      maxzoom: 19
    }
  ]
}

function inferVehicle(mode?: string): VideoSettings['vehicle'] {
  const m = (mode || '').toLowerCase()
  if (m.includes('train')) return 'train'
  if (m.includes('flight')) return 'flight'
  if (m.includes('bus')) return 'bus'
  if (m.includes('bike') || m.includes('motor')) return 'bike'
  return 'car'
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

// Draw a sleek top-down 3D-styled white car/SUV matching TravelBoast video
function drawTopDownCar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angleRad: number,
  isSuv: boolean
) {
  const w = isSuv ? 22 : 20
  const h = isSuv ? 44 : 40

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angleRad)

  // Drop shadow on road
  ctx.fillStyle = 'rgba(15, 23, 42, 0.34)'
  drawRoundedRect(ctx, -w / 2 + 2, -h / 2 + 4, w, h, 7)
  ctx.fill()

  // Car main body
  ctx.fillStyle = '#FFFFFF'
  ctx.strokeStyle = '#94A3B8'
  ctx.lineWidth = 1.5
  drawRoundedRect(ctx, -w / 2, -h / 2, w, h, 7)
  ctx.fill()
  ctx.stroke()

  // Front windshield
  ctx.fillStyle = '#1E293B'
  drawRoundedRect(ctx, -w / 2 + 3, -h / 2 + 9, w - 6, 9, 3)
  ctx.fill()

  // Roof & panoramic glass
  ctx.fillStyle = isSuv ? '#E2E8F0' : '#F8FAFC'
  drawRoundedRect(ctx, -w / 2 + 3.5, -h / 2 + 19, w - 7, h - 29, 2.5)
  ctx.fill()

  // Rear window
  ctx.fillStyle = '#334155'
  drawRoundedRect(ctx, -w / 2 + 3.5, h / 2 - 9, w - 7, 5, 2)
  ctx.fill()

  // Headlights
  ctx.fillStyle = '#FEF08A'
  ctx.fillRect(-w / 2 + 2.5, -h / 2 + 1, 4, 2.5)
  ctx.fillRect(w / 2 - 6.5, -h / 2 + 1, 4, 2.5)

  // Taillights
  ctx.fillStyle = '#EF4444'
  ctx.fillRect(-w / 2 + 2.5, h / 2 - 2.5, 4, 2)
  ctx.fillRect(w / 2 - 6.5, h / 2 - 2.5, 4, 2)

  ctx.restore()
}

function fileToResizedDataUrl(file: File, maxDim = 720): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const ratio = Math.min(1, maxDim / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * ratio))
        const h = Math.max(1, Math.round(img.height * ratio))
        const c = document.createElement('canvas')
        c.width = w
        c.height = h
        const ctx = c.getContext('2d')
        if (!ctx) return resolve(String(reader.result))
        ctx.drawImage(img, 0, 0, w, h)
        resolve(c.toDataURL('image/jpeg', 0.84))
      }
      img.onerror = () => reject(new Error('Image load failed'))
      img.src = String(reader.result)
    }
    reader.onerror = () => reject(new Error('File read failed'))
    reader.readAsDataURL(file)
  })
}

function buildFallbackCurve(stops: VideoStop[]): [number, number][] {
  if (stops.length === 0) return []
  if (stops.length === 1) return [[stops[0].lng, stops[0].lat]]
  const pts: [number, number][] = []
  const stepsPerLeg = 24
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]
    const b = stops[i + 1]
    for (let s = 0; s < stepsPerLeg; s++) {
      const u = s / stepsPerLeg
      pts.push([a.lng + (b.lng - a.lng) * u, a.lat + (b.lat - a.lat) * u])
    }
  }
  const last = stops[stops.length - 1]
  pts.push([last.lng, last.lat])
  return pts
}

function downsampleCoords(coords: [number, number][], maxPts = 220): [number, number][] {
  if (coords.length <= maxPts) return coords
  const res: [number, number][] = [coords[0]]
  const step = (coords.length - 1) / (maxPts - 1)
  for (let i = 1; i < maxPts - 1; i++) {
    res.push(coords[Math.round(i * step)])
  }
  res.push(coords[coords.length - 1])
  return res
}

function easeOutCubic(x: number) {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3)
}

export default function JourneyVideoStudio({
  trip,
  initialStops,
  onStopsChange
}: {
  trip: any
  initialStops: VideoStop[]
  onStopsChange?: (stops: VideoStop[]) => void
}) {
  const tripId = String(trip?.id || trip?.destination || trip?.title || 'trip')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
  const storageKey = `travelmate_video_studio_${tripId}`

  const defaultSettings: VideoSettings = useMemo(
    () => ({
      vehicle: inferVehicle(trip?.mode),
      aspect: '9:16',
      durationSec: 18,
      routeColor: '#DC2626',
      handle: '@TravelMate',
      showHandle: true,
      showKmBadge: true
    }),
    [trip?.mode]
  )

  const [stops, setStops] = useState<VideoStop[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed?.stops) && parsed.stops.length > 0) {
          return parsed.stops
        }
      }
    } catch {
      // ignore storage errors
    }
    return initialStops
  })

  const [settings, setSettings] = useState<VideoSettings>(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed?.settings) return { ...defaultSettings, ...parsed.settings }
      }
    } catch {
      // ignore storage errors
    }
    return defaultSettings
  })

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ stops, settings }))
    } catch {
      // ignore quota errors
    }
    onStopsChange?.(stops)
  }, [stops, settings, storageKey])

  // MapLibre & Canvas HUD refs
  const mapContainerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const mapReadyRef = useRef(false)
  const hudCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const photoCacheRef = useRef<Map<string, HTMLImageElement | 'loading' | 'error'>>(new Map())

  // Real highway path fetched from OSRM (falls back smoothly for Flight or offline)
  const [roadCoords, setRoadCoords] = useState<[number, number][]>(() => buildFallbackCurve(stops))

  const [playing, setPlaying] = useState(false)
  const [timeline, setTimeline] = useState(0) // 0..1
  const [mapLoaded, setMapLoaded] = useState(false)
  const [assetTick, setAssetTick] = useState(0)
  const [recording, setRecording] = useState(false)
  const [recordPct, setRecordPct] = useState(0)
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const autoPlayedRef = useRef(false)

  // TravelAI auto-stop generation
  const [aiGenerating, setAiGenerating] = useState(false)
  const autoRequestedRef = useRef(false)

  // Manual "+ Add Stop" state
  const [showAddStop, setShowAddStop] = useState(false)
  const [newStopName, setNewStopName] = useState('')
  const [newStopDay, setNewStopDay] = useState('1')
  const [newStopKm, setNewStopKm] = useState('')
  const [newStopLat, setNewStopLat] = useState('')
  const [newStopLng, setNewStopLng] = useState('')
  const [newStopPhoto, setNewStopPhoto] = useState('')
  const [locating, setLocating] = useState(false)
  const [addError, setAddError] = useState('')

  const dims = settings.aspect === '9:16' ? { w: 540, h: 960 } : { w: 960, h: 540 }

  // Fetch real highway geometry via OSRM whenever stops or vehicle mode changes
  useEffect(() => {
    let cancelled = false
    const fallback = buildFallbackCurve(stops)
    setRoadCoords(fallback)

    if (stops.length < 2 || settings.vehicle === 'flight') {
      return
    }

    const waypointsStr = stops.map(s => `${s.lng},${s.lat}`).join(';')
    fetch(
      `https://router.project-osrm.org/route/v1/driving/${waypointsStr}?overview=simplified&geometries=geojson`
    )
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (cancelled) return
        const coords = data?.routes?.[0]?.geometry?.coordinates
        if (Array.isArray(coords) && coords.length >= 2) {
          setRoadCoords(downsampleCoords(coords, 240))
        }
      })
      .catch(() => {
        // Keep clean fallback curve
      })

    return () => {
      cancelled = true
    }
  }, [stops, settings.vehicle])

  // Preload Polaroid images with CORS safety
  const loadCorsImage = useCallback(
    (
      url: string,
      cache: Map<string, HTMLImageElement | 'loading' | 'error'>
    ): HTMLImageElement | null => {
      if (!url) return null
      const existing = cache.get(url)
      if (existing === 'loading' || existing === 'error') return null
      if (existing) return existing

      cache.set(url, 'loading')
      const img = new Image()
      if (!url.startsWith('data:')) {
        img.crossOrigin = 'anonymous'
      }
      img.onload = () => {
        cache.set(url, img)
        setAssetTick(t => t + 1)
      }
      img.onerror = () => {
        cache.set(url, 'error')
      }
      img.src = url
      return null
    },
    []
  )

  useEffect(() => {
    const fallbackImg = trip?.image || trip?.coverImage || ''
    stops.forEach((s, idx) => {
      const imgUrl = s.image || (idx === stops.length - 1 ? fallbackImg : '')
      if (imgUrl) loadCorsImage(imgUrl, photoCacheRef.current)
    })
  }, [stops, trip?.image, trip?.coverImage, loadCorsImage])

  // Auto-generate stops with TravelAI if trip has < 2 stops
  const handleAutoGenerateStops = useCallback(async () => {
    if (aiGenerating) return
    setAiGenerating(true)
    setStatusMsg('TravelAI is building your route stops for video...')

    try {
      const daySummaries = Array.isArray(trip?.itinerary)
        ? trip.itinerary.map((d: any) => `Day ${d.day}: ${d.title} (${d.route || ''})`).join('; ')
        : Array.isArray(trip?.days)
          ? trip.days.map((d: any) => `Day ${d.day}: ${d.title} (${d.route || ''})`).join('; ')
          : ''

      const originName = trip?.origin || 'Pune'
      const destName = trip?.destination || trip?.name || 'Destination'
      const daysNum = trip?.daysCount || trip?.days?.length || 4

      const prompt = `Generate exact geographic stops for a TravelBoast route video.
TRIP: ${originName} to ${destName} (${daysNum} days, Mode: ${trip?.mode || 'Car'})
ITINERARY: ${daySummaries || `${originName} to ${destName}`}
Return ONLY valid JSON with routeSummary and days array, where each day has stops: [{name, lat, lng, day, km}]. Make sure total stops across days is 4 to 8 real places in route order starting at ${originName} (km 0) and ending at ${destName}.`

      const raw = await askTravelAI([{ role: 'user', parts: [{ text: prompt }] }], 'itinerary')
      const cleaned = raw.replace(/```json|```/gi, '').trim()
      const jsonStr = cleaned.match(/\{[\s\S]*\}/)?.[0] || cleaned
      const parsed = JSON.parse(jsonStr)

      const collected: VideoStop[] = (Array.isArray(parsed?.days) ? parsed.days : [])
        .flatMap((d: any, i: number) =>
          Array.isArray(d?.stops)
            ? d.stops.map((s: any) => ({
                name: String(s?.name || '').trim(),
                lat: Number(s?.lat),
                lng: Number(s?.lng),
                day: typeof s?.day === 'number' ? d.day : d?.day || i + 1,
                km: typeof s?.km === 'number' ? s.km : Number(s?.km) || 0,
                image: s?.image ? String(s?.image).trim() : undefined
              }))
            : []
        )
        .filter((s: VideoStop) => s.name && Number.isFinite(s.lat) && Number.isFinite(s.lng))

      if (collected.length >= 2) {
        const fallbackImg = trip?.image || trip?.coverImage || ''
        const enriched = collected.map((s, idx) => {
          const prev = stops.find(p => p.name.toLowerCase() === s.name.toLowerCase())
          return {
            ...s,
            image: prev?.image || (idx === collected.length - 1 ? fallbackImg : undefined)
          }
        })
        setStops(enriched)
        setStatusMsg(`✓ Auto-generated ${enriched.length} stops from TravelAI!`)
      } else {
        setStatusMsg('Could not parse route coordinates. Try adding stops manually below.')
      }
    } catch {
      setStatusMsg('TravelAI stop lookup timed out. You can tap Auto-Sync again or add stops manually.')
    } finally {
      setAiGenerating(false)
      setTimeout(() => setStatusMsg(null), 3500)
    }
  }, [aiGenerating, trip, stops])

  useEffect(() => {
    if (!autoRequestedRef.current && stops.length < 2 && (trip?.destination || trip?.name)) {
      autoRequestedRef.current = true
      handleAutoGenerateStops()
    }
  }, [stops.length, trip?.destination, trip?.name, handleAutoGenerateStops])

  // Build exact path distances, stop vertex alignments, and Polaroid pause windows
  const journeyPlan = useMemo(() => {
    const path = roadCoords.length >= 2 ? roadCoords : buildFallbackCurve(stops)
    if (path.length < 2 || stops.length === 0) {
      return {
        path,
        cumFrac: [0],
        stopFracs: [0],
        totalKm: trip?.totalDistanceKm || stops[stops.length - 1]?.km || 0,
        overviewCenter: [78.96, 20.59] as [number, number],
        overviewZoom: 4,
        driveZoom: 6.2,
        driveStart: 0.06,
        driveEnd: 0.87,
        holdWindows: [] as { stopIdx: number; pathFrac: number; startT: number; endT: number }[]
      }
    }

    // Cumulative arc length along path
    const cumDist: number[] = [0]
    let totalArc = 0
    for (let i = 1; i < path.length; i++) {
      const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1])
      totalArc += d
      cumDist.push(totalArc)
    }
    const cumFrac = cumDist.map(d => (totalArc > 0 ? d / totalArc : 0))

    // Map each stop sequentially onto nearest forward vertex along path
    const stopFracs: number[] = []
    let searchStart = 0
    stops.forEach((s, idx) => {
      if (idx === 0) {
        stopFracs.push(0)
        return
      }
      if (idx === stops.length - 1) {
        stopFracs.push(1)
        return
      }
      let bestIdx = searchStart
      let bestDist = Infinity
      for (let i = searchStart; i < path.length; i++) {
        const d = Math.hypot(path[i][0] - s.lng, path[i][1] - s.lat)
        if (d < bestDist) {
          bestDist = d
          bestIdx = i
        }
      }
      searchStart = bestIdx
      stopFracs.push(cumFrac[bestIdx])
    })

    // Bounding box & overview/drive zooms
    const lngs = path.map(p => p[0])
    const lats = path.map(p => p[1])
    const minLng = Math.min(...lngs)
    const maxLng = Math.max(...lngs)
    const minLat = Math.min(...lats)
    const maxLat = Math.max(...lats)
    const spanLng = Math.max(0.5, maxLng - minLng)
    const spanLat = Math.max(0.5, maxLat - minLat)

    const overviewZoom = Math.max(
      2.6,
      Math.min(9.5, Math.log2(Math.min(360 / (spanLng * 1.9), 180 / (spanLat * 1.9))))
    )
    const driveZoom = Math.max(5.2, Math.min(10.8, overviewZoom + 1.9))

    const totalKm = Math.max(
      trip?.totalDistanceKm || 0,
      stops[stops.length - 1]?.km || 0,
      1
    )

    // Hold windows at imaged stops (so car pauses while Polaroid card pops up!)
    const driveStart = 0.06
    const driveEnd = 0.87
    const driveSpan = driveEnd - driveStart
    const fallbackImg = trip?.image || trip?.coverImage || ''

    const imagedStops = stops
      .map((s, idx) => {
        const hasImg = Boolean(s.image || (idx === stops.length - 1 && fallbackImg))
        return hasImg && idx > 0 ? { stopIdx: idx, pathFrac: stopFracs[idx] } : null
      })
      .filter(Boolean) as { stopIdx: number; pathFrac: number }[]

    const holdWidth = Math.min(0.085, (driveSpan * 0.42) / Math.max(1, imagedStops.length))
    const totalHold = holdWidth * imagedStops.length
    const activeMoveSpan = Math.max(0.15, driveSpan - totalHold)

    // Place holds cleanly inside [driveStart, driveEnd] in order
    let accHoldBefore = 0
    const holdWindows = imagedStops.map(item => {
      const startT = driveStart + item.pathFrac * activeMoveSpan + accHoldBefore
      const endT = startT + holdWidth
      accHoldBefore += holdWidth
      return {
        stopIdx: item.stopIdx,
        pathFrac: item.pathFrac,
        startT,
        endT
      }
    })

    return {
      path,
      cumFrac,
      stopFracs,
      totalKm,
      overviewCenter: [(minLng + maxLng) / 2, (minLat + maxLat) / 2] as [number, number],
      overviewZoom,
      driveZoom,
      driveStart,
      driveEnd,
      holdWindows
    }
  }, [roadCoords, stops, trip?.totalDistanceKm, trip?.image, trip?.coverImage])

  // Convert normalized timeline t (0..1) -> exact car position, visible path slice, and active Polaroid
  const evaluateStateAtT = useCallback(
    (t: number) => {
      const {
        path,
        cumFrac,
        stopFracs,
        driveStart,
        driveEnd,
        holdWindows,
        overviewCenter,
        overviewZoom,
        driveZoom
      } = journeyPlan

      if (path.length < 2 || stops.length === 0) {
        return {
          carLngLat: [78.96, 20.59] as [number, number],
          headingLngLat: [78.96, 20.6] as [number, number],
          visiblePath: path,
          reachedStopsCount: 0,
          pathFrac: 0,
          camCenter: overviewCenter,
          camZoom: overviewZoom,
          camPitch: 15,
          activePopup: null as { stopIdx: number; localP: number } | null
        }
      }

      // Check if t is inside any stop Polaroid hold window
      let pathFrac = 0
      let activePopup: { stopIdx: number; localP: number } | null = null

      if (t <= driveStart) {
        pathFrac = 0
      } else if (t >= driveEnd) {
        pathFrac = 1
      } else {
        const insideHold = holdWindows.find(w => t >= w.startT && t <= w.endT)
        if (insideHold) {
          pathFrac = insideHold.pathFrac
          activePopup = {
            stopIdx: insideHold.stopIdx,
            localP: (t - insideHold.startT) / Math.max(0.0001, insideHold.endT - insideHold.startT)
          }
        } else {
          const totalHoldTime = holdWindows.reduce((s, w) => s + (w.endT - w.startT), 0)
          const holdElapsed = holdWindows
            .filter(w => w.endT < t)
            .reduce((s, w) => s + (w.endT - w.startT), 0)
          const activeMoveSpan = Math.max(0.001, driveEnd - driveStart - totalHoldTime)
          pathFrac = Math.max(0, Math.min(1, (t - driveStart - holdElapsed) / activeMoveSpan))
        }
      }

      // Locate car along polyline by cumulative fraction
      let segIdx = 0
      for (let i = 0; i < cumFrac.length - 1; i++) {
        if (pathFrac >= cumFrac[i] && pathFrac <= cumFrac[i + 1]) {
          segIdx = i
          break
        }
        if (i === cumFrac.length - 2) segIdx = i
      }
      const f0 = cumFrac[segIdx]
      const f1 = cumFrac[segIdx + 1] ?? f0
      const segU = f1 > f0 ? (pathFrac - f0) / (f1 - f0) : 0
      const pA = path[segIdx]
      const pB = path[segIdx + 1] || pA
      const carLngLat: [number, number] = [
        pA[0] + (pB[0] - pA[0]) * segU,
        pA[1] + (pB[1] - pA[1]) * segU
      ]
      const lookIdx = Math.min(path.length - 1, segIdx + 3)
      const headingLngLat = path[lookIdx] || pB

      const visiblePath: [number, number][] = [...path.slice(0, segIdx + 1), carLngLat]
      const reachedStopsCount = stopFracs.filter(sf => pathFrac + 0.002 >= sf).length

      // Camera trajectory: Intro Zoom-In -> Follow Car (pitched 3D) -> Outro Zoom-Out
      let camCenter = carLngLat
      let camZoom = driveZoom
      let camPitch = 54

      if (t < driveStart) {
        const k = easeOutCubic(t / Math.max(0.001, driveStart))
        camCenter = [
          overviewCenter[0] + (carLngLat[0] - overviewCenter[0]) * k,
          overviewCenter[1] + (carLngLat[1] - overviewCenter[1]) * k
        ]
        camZoom = overviewZoom + (driveZoom - overviewZoom) * k
        camPitch = 14 + (54 - 14) * k
      } else if (t > driveEnd) {
        const k = easeOutCubic((t - driveEnd) / Math.max(0.001, 1 - driveEnd))
        camCenter = [
          carLngLat[0] + (overviewCenter[0] - carLngLat[0]) * k,
          carLngLat[1] + (overviewCenter[1] - carLngLat[1]) * k
        ]
        camZoom = driveZoom + (overviewZoom - driveZoom) * k
        camPitch = 54 + (16 - 54) * k
      }

      return {
        carLngLat,
        headingLngLat,
        visiblePath,
        reachedStopsCount,
        pathFrac,
        camCenter,
        camZoom,
        camPitch,
        activePopup
      }
    },
    [journeyPlan, stops.length]
  )

  // Initialize MapLibre 3D instance (Free OpenFreeMap Liberty vector style -> ZERO API keys!)
  useEffect(() => {
    const container = mapContainerRef.current
    if (!container) return

    try {
      ;(maplibregl as any).setWorkerUrl?.('/maplibre-gl-worker.js')
    } catch {
      // ignore
    }

    mapReadyRef.current = false
    setMapLoaded(false)

    let usedFallback = false
    const map = new maplibregl.Map({
      container,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: journeyPlan.overviewCenter,
      zoom: journeyPlan.overviewZoom,
      pitch: 14,
      bearing: 0,
      interactive: false,
      attributionControl: false,
      canvasContextAttributes: {
        preserveDrawingBuffer: true,
        antialias: true
      }
    } as any)

    mapRef.current = map

    const addRouteLayers = () => {
      if (!map.getSource('video-route')) {
        map.addSource('video-route', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: journeyPlan.path.slice(0, 2) }
          }
        })
      }
      if (!map.getLayer('video-route-casing')) {
        map.addLayer({
          id: 'video-route-casing',
          type: 'line',
          source: 'video-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.9 }
        })
      }
      if (!map.getLayer('video-route-line')) {
        map.addLayer({
          id: 'video-route-line',
          type: 'line',
          source: 'video-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': settings.routeColor, 'line-width': 5.5 }
        })
      }
      if (!map.getSource('video-stops')) {
        map.addSource('video-stops', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] }
        })
      }
      if (!map.getLayer('video-stops-pins')) {
        map.addLayer({
          id: 'video-stops-pins',
          type: 'circle',
          source: 'video-stops',
          paint: {
            'circle-radius': 6.5,
            'circle-color': settings.routeColor,
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#ffffff'
          }
        })
      }
      mapReadyRef.current = true
      setMapLoaded(true)
    }

    map.on('style.load', addRouteLayers)

    map.on('error', () => {
      if (!usedFallback && !mapReadyRef.current) {
        usedFallback = true
        try {
          map.setStyle(ESRI_FALLBACK_STYLE)
        } catch {
          // ignore
        }
      }
    })

    return () => {
      mapReadyRef.current = false
      map.remove()
      mapRef.current = null
    }
  }, [dims.w, dims.h])

  // Keep route line color in sync dynamically
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReadyRef.current) return
    try {
      if (map.getLayer('video-route-line')) {
        map.setPaintProperty('video-route-line', 'line-color', settings.routeColor)
      }
      if (map.getLayer('video-stops-pins')) {
        map.setPaintProperty('video-stops-pins', 'circle-color', settings.routeColor)
      }
    } catch {
      // ignore
    }
  }, [settings.routeColor, mapLoaded])

  // Draw crisp HUD overlay (horizon haze, car/vehicle, red KM badge, Polaroid popup, watermarks)
  const drawHud = useCallback(
    (ctx: CanvasRenderingContext2D, W: number, H: number, t: number, map: maplibregl.Map | null) => {
      const state = evaluateStateAtT(t)

      // Soft blue atmospheric sky horizon fade at top when map is pitched 3D
      if (state.camPitch > 20) {
        const hazeH = H * 0.16 * Math.min(1, state.camPitch / 54)
        const haze = ctx.createLinearGradient(0, 0, 0, hazeH)
        haze.addColorStop(0, 'rgba(186, 230, 253, 0.78)')
        haze.addColorStop(0.6, 'rgba(224, 242, 254, 0.35)')
        haze.addColorStop(1, 'rgba(224, 242, 254, 0)')
        ctx.fillStyle = haze
        ctx.fillRect(0, 0, W, hazeH)
      }

      // Project vehicle & heading to canvas space
      if (map && stops.length > 0) {
        const rect = map.getContainer().getBoundingClientRect()
        const scaleX = rect.width > 0 ? W / rect.width : 1
        const scaleY = rect.height > 0 ? H / rect.height : 1

        const pCar = map.project(state.carLngLat)
        const pHead = map.project(state.headingLngLat)
        const cx = pCar.x * scaleX
        const cy = pCar.y * scaleY
        const hx = pHead.x * scaleX
        const hy = pHead.y * scaleY
        const angle =
          Math.hypot(hx - cx, hy - cy) > 1 ? Math.atan2(hx - cx, -(hy - cy)) : 0

        // Live Red KM Counter Pill right beside/below vehicle
        const liveKm = Math.round(journeyPlan.totalKm * state.pathFrac)
        if (settings.showKmBadge && t <= journeyPlan.driveEnd + 0.03) {
          const kmText = `${liveKm} km`
          ctx.save()
          ctx.font = '800 16px sans-serif'
          const tw = ctx.measureText(kmText).width
          const pillW = tw + 22
          const pillH = 30
          const px = Math.min(W - pillW - 14, Math.max(14, cx - pillW / 2))
          const py = Math.min(H - pillH - 18, cy + 30)

          ctx.shadowColor = 'rgba(0,0,0,0.28)'
          ctx.shadowBlur = 8
          ctx.shadowOffsetY = 3
          ctx.fillStyle = settings.routeColor
          drawRoundedRect(ctx, px, py, pillW, pillH, 15)
          ctx.fill()

          ctx.shadowBlur = 0
          ctx.lineWidth = 2
          ctx.strokeStyle = '#FFFFFF'
          ctx.stroke()

          ctx.fillStyle = '#FFFFFF'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(kmText, px + pillW / 2, py + pillH / 2 + 1)
          ctx.restore()
        }

        // Moving Vehicle Sprite
        if (t <= journeyPlan.driveEnd + 0.03) {
          if (settings.vehicle === 'car' || settings.vehicle === 'suv') {
            drawTopDownCar(ctx, cx, cy, angle, settings.vehicle === 'suv')
          } else {
            const vEmoji =
              VEHICLE_OPTIONS.find(v => v.id === settings.vehicle)?.emoji || '🚗'
            ctx.save()
            ctx.translate(cx, cy)
            ctx.beginPath()
            ctx.ellipse(0, 12, 16, 7, 0, 0, Math.PI * 2)
            ctx.fillStyle = 'rgba(15, 23, 42, 0.25)'
            ctx.fill()
            ctx.font = '36px sans-serif'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.fillText(vEmoji, 0, -2)
            ctx.restore()
          }
        }
      }

      // Polaroid Photo Card Popup at Stop (matches video: tilted blue backing + white Polaroid + caption)
      if (state.activePopup) {
        const stop = stops[state.activePopup.stopIdx]
        const fallbackImg = trip?.image || trip?.coverImage || ''
        const imgUrl =
          stop?.image || (state.activePopup.stopIdx === stops.length - 1 ? fallbackImg : '')
        const loadedImg = imgUrl ? loadCorsImage(imgUrl, photoCacheRef.current) : null
        const localP = state.activePopup.localP

        const alpha =
          localP < 0.16 ? localP / 0.16 : localP > 0.84 ? (1 - localP) / 0.16 : 1
        const popScale = 0.86 + 0.14 * Math.min(1, localP / 0.2)
        const cardW = Math.min(W * 0.72, 340)
        const cardH = cardW * 1.08

        ctx.save()
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
        ctx.translate(W / 2, H * 0.48)
        ctx.scale(popScale, popScale)

        // Tilted blue shadow backing card
        ctx.save()
        ctx.rotate(-0.075)
        ctx.shadowColor = 'rgba(0,0,0,0.22)'
        ctx.shadowBlur = 18
        ctx.fillStyle = '#3B6CB7'
        drawRoundedRect(ctx, -cardW / 2 - 4, -cardH / 2 - 2, cardW + 8, cardH + 6, 8)
        ctx.fill()
        ctx.restore()

        // Main white Polaroid frame
        ctx.shadowColor = 'rgba(0,0,0,0.28)'
        ctx.shadowBlur = 24
        ctx.shadowOffsetY = 8
        ctx.fillStyle = '#FFFFFF'
        drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 6)
        ctx.fill()
        ctx.shadowBlur = 0

        const pad = 16
        const photoW = cardW - pad * 2
        const photoH = cardH - pad * 2 - 48
        const px = -cardW / 2 + pad
        const py = -cardH / 2 + pad

        ctx.save()
        drawRoundedRect(ctx, px, py, photoW, photoH, 4)
        ctx.clip()
        if (loadedImg) {
          const imgRatio = loadedImg.width / loadedImg.height
          const boxRatio = photoW / photoH
          let sx = 0
          let sy = 0
          let sw = loadedImg.width
          let sh = loadedImg.height
          if (imgRatio > boxRatio) {
            sw = loadedImg.height * boxRatio
            sx = (loadedImg.width - sw) / 2
          } else {
            sh = loadedImg.width / boxRatio
            sy = (loadedImg.height - sh) / 2
          }
          ctx.drawImage(loadedImg, sx, sy, sw, sh, px, py, photoW, photoH)
        } else {
          const g = ctx.createLinearGradient(px, py, px + photoW, py + photoH)
          g.addColorStop(0, '#0EA5E9')
          g.addColorStop(1, '#1E3A8A')
          ctx.fillStyle = g
          ctx.fillRect(px, py, photoW, photoH)
          ctx.fillStyle = '#FFFFFF'
          ctx.font = 'bold 28px sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText('📸', 0, py + photoH / 2)
        }
        ctx.restore()

        // Caption below photo
        ctx.fillStyle = '#1A1D29'
        ctx.font = '700 18px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const captionText = stop.caption || stop.name
        const maxTextW = cardW - 28
        let displayCap = captionText
        while (ctx.measureText(displayCap).width > maxTextW && displayCap.length > 4) {
          displayCap = `${displayCap.slice(0, -2)}…`
        }
        ctx.fillText(captionText === displayCap ? captionText : displayCap, 0, cardH / 2 - 30)
        ctx.restore()
      }

      // Subtle watermark handle
      if (settings.showHandle && settings.handle.trim()) {
        ctx.save()
        ctx.font = '700 14px sans-serif'
        ctx.textAlign = 'right'
        ctx.fillStyle = 'rgba(255,255,255,0.95)'
        ctx.shadowColor = 'rgba(0,0,0,0.45)'
        ctx.shadowBlur = 4
        ctx.fillText(settings.handle.trim(), W - 16, 26)
        ctx.restore()
      }

      // End-of-video full journey distance pill
      if (t > journeyPlan.driveEnd + 0.03) {
        const fadeOutEnd = Math.min(1, (t - journeyPlan.driveEnd - 0.03) / 0.08)
        ctx.save()
        ctx.globalAlpha = fadeOutEnd
        const totalBadge = `${journeyPlan.totalKm.toLocaleString('en-IN')} km`
        ctx.font = '900 22px sans-serif'
        const bw = ctx.measureText(totalBadge).width + 32
        ctx.fillStyle = settings.routeColor
        drawRoundedRect(ctx, W - bw - 18, H - 56, bw, 38, 12)
        ctx.fill()
        ctx.strokeStyle = '#FFFFFF'
        ctx.lineWidth = 2.5
        ctx.stroke()
        ctx.fillStyle = '#FFFFFF'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(totalBadge, W - bw / 2 - 18, H - 36)
        ctx.restore()
      }
    },
    [evaluateStateAtT, stops, journeyPlan, settings, trip, loadCorsImage]
  )

  // Synchronize MapLibre camera + GeoJSON path + HUD overlay for any timeline t
  const syncSceneToT = useCallback(
    (t: number) => {
      const map = mapRef.current
      const state = evaluateStateAtT(t)

      if (map && mapReadyRef.current) {
        try {
          map.jumpTo({
            center: state.camCenter,
            zoom: state.camZoom,
            pitch: state.camPitch,
            bearing: 0
          })

          const routeSrc = map.getSource('video-route') as maplibregl.GeoJSONSource | undefined
          if (routeSrc && state.visiblePath.length >= 2) {
            routeSrc.setData({
              type: 'Feature',
              properties: {},
              geometry: { type: 'LineString', coordinates: state.visiblePath }
            })
          }

          const stopSrc = map.getSource('video-stops') as maplibregl.GeoJSONSource | undefined
          if (stopSrc) {
            const visibleCount = t > journeyPlan.driveEnd ? stops.length : state.reachedStopsCount
            stopSrc.setData({
              type: 'FeatureCollection',
              features: stops.slice(0, visibleCount).map(s => ({
                type: 'Feature',
                properties: { name: s.name },
                geometry: { type: 'Point', coordinates: [s.lng, s.lat] }
              }))
            })
          }
        } catch {
          // ignore transient style reload errors
        }
      }

      const hudCanvas = hudCanvasRef.current
      if (hudCanvas) {
        const ctx = hudCanvas.getContext('2d')
        if (ctx) {
          ctx.clearRect(0, 0, hudCanvas.width, hudCanvas.height)
          drawHud(ctx, hudCanvas.width, hudCanvas.height, t, map)
        }
      }
    },
    [evaluateStateAtT, journeyPlan.driveEnd, stops, drawHud]
  )

  // Render scene whenever timeline, route, mapLoaded, or images update
  useEffect(() => {
    syncSceneToT(timeline)
  }, [timeline, mapLoaded, assetTick, syncSceneToT])

  // Auto-play once when map first finishes loading so user immediately sees the video animation
  useEffect(() => {
    if (mapLoaded && !autoPlayedRef.current && stops.length >= 2) {
      autoPlayedRef.current = true
      setTimeline(0)
      setPlaying(true)
    }
  }, [mapLoaded, stops.length])

  // Continuous playback loop
  useEffect(() => {
    if (!playing) return
    let rafId = 0
    let lastTs = performance.now()
    const totalMs = settings.durationSec * 1000

    const tick = (now: number) => {
      const dt = now - lastTs
      lastTs = now
      setTimeline(prev => {
        const next = prev + dt / totalMs
        if (next >= 1) {
          setPlaying(false)
          return 1
        }
        return next
      })
      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [playing, settings.durationSec])

  // Real Video Export (.webm) compositing MapLibre WebGL canvas + HUD Canvas
  const handleRecordAndDownload = () => {
    const map = mapRef.current
    if (!map || !mapReadyRef.current || stops.length < 2) {
      setStatusMsg('Map is still loading. Please wait a second and tap again.')
      return
    }

    const recordCanvas = document.createElement('canvas')
    recordCanvas.width = dims.w
    recordCanvas.height = dims.h
    const recordCtx = recordCanvas.getContext('2d')

    if (!recordCtx || typeof MediaRecorder === 'undefined' || !recordCanvas.captureStream) {
      setStatusMsg('Video export is not supported in this browser.')
      return
    }

    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl)
      setDownloadUrl(null)
    }

    setPlaying(false)
    setRecording(true)
    setRecordPct(0)
    setStatusMsg('Rendering 3D Journey Video...')

    const stream = recordCanvas.captureStream(30)
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : ''

    let recorder: MediaRecorder
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
    } catch {
      setRecording(false)
      setStatusMsg('Could not initialize video recorder.')
      return
    }

    const chunks: BlobPart[] = []
    recorder.ondataavailable = e => {
      if (e.data && e.data.size > 0) chunks.push(e.data)
    }

    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType || 'video/webm' })
      const url = URL.createObjectURL(blob)
      setDownloadUrl(url)
      setRecording(false)
      setRecordPct(100)
      setStatusMsg('✓ Journey Video Ready & Downloaded!')

      const slug = (trip?.destination || trip?.title || 'journey')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
      const a = document.createElement('a')
      a.href = url
      a.download = `${slug || 'travelmate'}-journey-video.webm`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    }

    recorder.start(100)
    const totalMs = settings.durationSec * 1000
    const startTs = performance.now()

    const stepRecord = (now: number) => {
      const elapsed = now - startTs
      const t = Math.min(1, elapsed / totalMs)
      setTimeline(t)
      setRecordPct(Math.round(t * 100))
      syncSceneToT(t)

      try {
        recordCtx.clearRect(0, 0, dims.w, dims.h)
        recordCtx.drawImage(map.getCanvas(), 0, 0, dims.w, dims.h)
        drawHud(recordCtx, dims.w, dims.h, t, map)
      } catch {
        // Fallback fill if WebGL buffer blocked
        recordCtx.fillStyle = '#9FD5EE'
        recordCtx.fillRect(0, 0, dims.w, dims.h)
        drawHud(recordCtx, dims.w, dims.h, t, map)
      }

      if (t < 1) {
        requestAnimationFrame(stepRecord)
      } else {
        setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop()
        }, 250)
      }
    }

    requestAnimationFrame(stepRecord)
  }

  // Stop photo upload handler
  const handleUploadStopPhoto = async (index: number, file?: File | null) => {
    if (!file) return
    try {
      const dataUrl = await fileToResizedDataUrl(file)
      setStops(prev => prev.map((s, i) => (i === index ? { ...s, image: dataUrl } : s)))
      setStatusMsg(`✓ Added photo to ${stops[index].name}`)
      setTimeout(() => setStatusMsg(null), 2500)
    } catch {
      setStatusMsg('Failed to read image file.')
    }
  }

  // Geocode helper for "+ Add Custom Stop"
  const handleLookupCoords = async () => {
    const q = newStopName.trim()
    if (!q) {
      setAddError('Enter a place name first to locate coordinates.')
      return
    }
    setLocating(true)
    setAddError('')
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`
      )
      const data = await res.json()
      if (Array.isArray(data) && data.length > 0) {
        setNewStopLat(Number(data[0].lat).toFixed(4))
        setNewStopLng(Number(data[0].lon).toFixed(4))
      } else {
        setAddError('Place not found on map. Try adding city/state name or enter lat/lng manually.')
      }
    } catch {
      setAddError('Could not look up location automatically.')
    } finally {
      setLocating(false)
    }
  }

  const handleAddStop = async () => {
    const name = newStopName.trim()
    if (!name) {
      setAddError('Please enter a stop name.')
      return
    }

    let lat = Number(newStopLat)
    let lng = Number(newStopLng)

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !newStopLat || !newStopLng) {
      setLocating(true)
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(name)}`
        )
        const data = await res.json()
        if (Array.isArray(data) && data.length > 0) {
          lat = Number(data[0].lat)
          lng = Number(data[0].lon)
        }
      } catch {
        // ignore
      } finally {
        setLocating(false)
      }
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setAddError('Tap Locate or enter valid latitude & longitude.')
      return
    }

    const lastKm = stops[stops.length - 1]?.km || 0
    const nextStop: VideoStop = {
      name,
      lat,
      lng,
      day: Math.max(1, parseInt(newStopDay || '1', 10) || 1),
      km: newStopKm ? parseInt(newStopKm, 10) || lastKm : lastKm + 120,
      image: newStopPhoto.trim() || undefined
    }

    setStops(prev => [...prev, nextStop])
    setNewStopName('')
    setNewStopKm('')
    setNewStopLat('')
    setNewStopLng('')
    setNewStopPhoto('')
    setShowAddStop(false)
    setAddError('')
  }

  const moveStop = (idx: number, dir: -1 | 1) => {
    const target = idx + dir
    if (target < 0 || target >= stops.length) return
    const next = [...stops]
    const tmp = next[idx]
    next[idx] = next[target]
    next[target] = tmp
    setStops(next)
  }

  const removeStop = (idx: number) => {
    setStops(prev => prev.filter((_, i) => i !== idx))
  }

  return (
    <div className="space-y-4">
      {/* Studio Player Card */}
      <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] overflow-hidden shadow-sm">
        {statusMsg && (
          <div className="px-4 py-2 bg-blue-50 border-b border-blue-100 text-xs font-semibold text-blue-700 flex items-center justify-between">
            <span>{statusMsg}</span>
            {recording && <span>{recordPct}%</span>}
          </div>
        )}

        {/* 3D Video Preview Stage */}
        <div className="bg-[#0B0E1A] p-3 sm:p-5 flex flex-col items-center">
          <div
            className={`relative rounded-2xl overflow-hidden shadow-2xl border border-white/15 bg-sky-200 ${
              settings.aspect === '9:16'
                ? 'w-full max-w-[320px] aspect-[9/16]'
                : 'w-full max-w-[640px] aspect-[16/9]'
            }`}
          >
            {/* 3D Tilted OpenFreeMap Vector Map */}
            <div ref={mapContainerRef} className="absolute inset-0 w-full h-full" />

            {/* Crisp HUD Overlay Canvas (Car, KM Badge, Polaroids, Handle) */}
            <canvas
              ref={hudCanvasRef}
              width={dims.w}
              height={dims.h}
              className="absolute inset-0 w-full h-full pointer-events-none z-10"
            />

            {!mapLoaded && (
              <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center z-20">
                <div className="bg-white/95 text-[#1A1D29] px-4 py-2 rounded-full text-xs font-bold shadow-lg">
                  Loading 3D Map & Roads...
                </div>
              </div>
            )}
          </div>

          {/* Playback Scrubber */}
          <div className="w-full max-w-[540px] mt-4 flex items-center gap-3">
            <button
              type="button"
              disabled={recording || stops.length < 2}
              onClick={() => {
                if (playing) {
                  setPlaying(false)
                } else {
                  if (timeline >= 0.99) setTimeline(0)
                  setPlaying(true)
                }
              }}
              className="px-4 py-2 rounded-full bg-white text-[#1A1D29] hover:bg-gray-100 text-xs font-extrabold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {playing ? '⏸ Pause' : timeline > 0.02 && timeline < 0.99 ? '▶ Resume' : '▶ Play Video'}
            </button>
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(timeline * 1000)}
              disabled={recording}
              onChange={e => {
                setPlaying(false)
                setTimeline(Number(e.target.value) / 1000)
              }}
              aria-label="Video timeline"
              className="flex-1 accent-red-500 cursor-pointer"
            />
            <span className="text-[11px] font-mono text-white/80 w-10 text-right">
              {Math.round(timeline * 100)}%
            </span>
          </div>

          {/* Primary Download CTA */}
          <div className="w-full max-w-[540px] mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={recording || stops.length < 2 || !mapLoaded}
              onClick={handleRecordAndDownload}
              className="flex-1 py-3 px-4 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-lg"
            >
              <Download className="w-4 h-4" />
              <span>
                {recording
                  ? `Rendering Video (${recordPct}%)...`
                  : 'Create & Download Journey Video'}
              </span>
            </button>

            {downloadUrl && (
              <a
                href={downloadUrl}
                download={`${(trip?.destination || 'journey').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-video.webm`}
                className="px-4 py-3 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
              >
                Save Again ⬇
              </a>
            )}
          </div>
        </div>

        {/* Customization Controls */}
        <div className="p-4 space-y-4 border-t border-[#E6EAF2] bg-[#F8FAFF]">
          <div>
            <div className="text-xs font-bold text-[#1A1D29] mb-2">Vehicle on Map</div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {VEHICLE_OPTIONS.map(v => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSettings(s => ({ ...s, vehicle: v.id }))}
                  className={`py-2 px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                    settings.vehicle === v.id
                      ? 'bg-[#1A1D29] text-white border-[#1A1D29]'
                      : 'bg-white text-[#4A5568] border-[#E6EAF2] hover:border-gray-300'
                  }`}
                >
                  <span>{v.emoji}</span>
                  <span>{v.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <div className="text-xs font-bold text-[#1A1D29] mb-1.5">Video Format</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(['9:16', '16:9'] as const).map(ar => (
                  <button
                    key={ar}
                    type="button"
                    onClick={() => setSettings(s => ({ ...s, aspect: ar }))}
                    className={`py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                      settings.aspect === ar
                        ? 'bg-[#1A1D29] text-white border-[#1A1D29]'
                        : 'bg-white text-[#4A5568] border-[#E6EAF2]'
                    }`}
                  >
                    {ar === '9:16' ? '📱 9:16 Reel' : '🖥️ 16:9 Wide'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-[#1A1D29] mb-1.5">Duration</div>
              <div className="grid grid-cols-3 gap-1.5">
                {([10, 18, 28] as const).map(sec => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setSettings(s => ({ ...s, durationSec: sec }))}
                    className={`py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                      settings.durationSec === sec
                        ? 'bg-[#1A1D29] text-white border-[#1A1D29]'
                        : 'bg-white text-[#4A5568] border-[#E6EAF2]'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-[#1A1D29] mb-1.5">Route Line Color</div>
              <div className="flex items-center gap-2">
                {ROUTE_COLORS.map(rc => (
                  <button
                    key={rc.color}
                    type="button"
                    title={rc.label}
                    onClick={() => setSettings(s => ({ ...s, routeColor: rc.color }))}
                    className={`flex-1 py-2 rounded-xl border text-[11px] font-bold cursor-pointer ${
                      settings.routeColor === rc.color
                        ? 'border-[#1A1D29] ring-2 ring-[#1A1D29]/20 bg-white'
                        : 'border-[#E6EAF2] bg-white text-gray-500'
                    }`}
                  >
                    <span
                      className={`inline-block w-3 h-3 rounded-full align-middle mr-1 ${
                        rc.color === '#DC2626'
                          ? 'bg-red-600'
                          : rc.color === '#0072FF'
                            ? 'bg-blue-600'
                            : rc.color === '#059669'
                              ? 'bg-emerald-600'
                              : 'bg-amber-600'
                      }`}
                    />
                    {rc.label.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs font-semibold text-[#1A1D29]">
              <input
                type="checkbox"
                checked={settings.showKmBadge}
                onChange={e => setSettings(s => ({ ...s, showKmBadge: e.target.checked }))}
                className="rounded accent-[#0072FF]"
              />
              <span>Show KM Counter Badge</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-[#1A1D29]">
              <input
                type="checkbox"
                checked={settings.showHandle}
                onChange={e => setSettings(s => ({ ...s, showHandle: e.target.checked }))}
                className="rounded accent-[#0072FF]"
              />
              <span>Watermark Handle:</span>
            </label>
            {settings.showHandle && (
              <input
                value={settings.handle}
                onChange={e => setSettings(s => ({ ...s, handle: e.target.value }))}
                placeholder="@yourhandle"
                className="px-3 py-1.5 rounded-xl bg-white border border-[#E6EAF2] text-xs font-semibold w-36"
              />
            )}
          </div>
        </div>
      </div>

      {/* Stops & Photo Manager */}
      <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-bold text-sm text-[#1A1D29]">
            📸 Stops & Photos ({stops.length})
          </h4>
          <button
            type="button"
            onClick={() => setShowAddStop(v => !v)}
            className="px-3.5 py-2 rounded-full bg-[#1A1D29] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Stop</span>
          </button>
        </div>

        {showAddStop && (
          <div className="p-3.5 rounded-2xl bg-[#F8FAFF] border border-[#BFD3FF] space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <div className="sm:col-span-2 flex gap-1.5">
                <input
                  value={newStopName}
                  onChange={e => setNewStopName(e.target.value)}
                  placeholder="Place name (e.g. Rishikesh)"
                  className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#E6EAF2] text-xs font-medium"
                />
                <button
                  type="button"
                  onClick={handleLookupCoords}
                  disabled={locating}
                  className="px-3 py-2 rounded-xl bg-blue-50 text-[#0072FF] text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{locating ? '...' : 'Locate'}</span>
                </button>
              </div>
              <input
                type="number"
                value={newStopDay}
                onChange={e => setNewStopDay(e.target.value)}
                placeholder="Day #"
                className="px-3 py-2 rounded-xl bg-white border border-[#E6EAF2] text-xs"
              />
              <input
                type="number"
                value={newStopKm}
                onChange={e => setNewStopKm(e.target.value)}
                placeholder="Total km"
                className="px-3 py-2 rounded-xl bg-white border border-[#E6EAF2] text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                value={newStopLat}
                onChange={e => setNewStopLat(e.target.value)}
                placeholder="Latitude (auto via Locate)"
                className="px-3 py-2 rounded-xl bg-white border border-[#E6EAF2] text-xs"
              />
              <input
                value={newStopLng}
                onChange={e => setNewStopLng(e.target.value)}
                placeholder="Longitude (auto via Locate)"
                className="px-3 py-2 rounded-xl bg-white border border-[#E6EAF2] text-xs"
              />
              <label
                onClick={(e) => {
                  if (!isPermissionGranted('media')) {
                    e.preventDefault()
                    const input = e.currentTarget.querySelector('input[type="file"]') as HTMLInputElement | null
                    runWithMediaPermission(
                      () => input?.click(),
                      'Allow TravelMate to access your photos to attach a stop photo.'
                    )
                  }
                }}
                className="px-3 py-2 rounded-xl bg-white border border-dashed border-[#0072FF] text-[#0072FF] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{newStopPhoto ? 'Photo Selected ✓' : 'Upload Stop Photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async e => {
                    const f = e.target.files?.[0]
                    if (f) {
                      const url = await fileToResizedDataUrl(f)
                      setNewStopPhoto(url)
                    }
                  }}
                />
              </label>
            </div>

            {addError && <div className="text-xs text-red-600 font-semibold">{addError}</div>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddStop(false)}
                className="px-3 py-1.5 rounded-full text-xs font-bold text-gray-500 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddStop}
                disabled={locating}
                className="px-4 py-1.5 rounded-full bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
              >
                Save Stop to Video
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2.5">
          {stops.map((stop, idx) => (
            <div
              key={`${stop.name}-${idx}`}
              className="p-3 rounded-2xl bg-[#F8FAFF] border border-[#E6EAF2] flex flex-wrap sm:flex-nowrap items-center gap-3"
            >
              <label
                onClick={(e) => {
                  if (!isPermissionGranted('media')) {
                    e.preventDefault()
                    const input = e.currentTarget.querySelector('input[type="file"]') as HTMLInputElement | null
                    runWithMediaPermission(
                      () => input?.click(),
                      'Allow TravelMate to access your photos to customize journey stops.'
                    )
                  }
                }}
                className="relative w-14 h-14 rounded-xl overflow-hidden bg-slate-200 shrink-0 cursor-pointer group border border-[#E6EAF2]"
              >
                {stop.image ? (
                  <img src={stop.image} alt={stop.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-[10px] font-bold text-slate-500">
                    <span>📷</span>
                    <span>Photo</span>
                  </div>
                )}
                <div className="absolute inset-0 bg-black/50 text-white text-[10px] font-bold opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  Change
                </div>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={e => handleUploadStopPhoto(idx, e.target.files?.[0])}
                />
              </label>

              <div className="flex-1 min-w-[180px] space-y-1.5">
                <input
                  value={stop.caption ?? stop.name}
                  onChange={e =>
                    setStops(prev =>
                      prev.map((s, i) =>
                        i === idx
                          ? { ...s, caption: e.target.value, name: e.target.value || s.name }
                          : s
                      )
                    )
                  }
                  placeholder="Stop title / Polaroid caption"
                  className="w-full px-2.5 py-1 rounded-lg bg-white border border-[#E6EAF2] text-xs font-bold text-[#1A1D29]"
                />
                <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
                  <span>Day</span>
                  <input
                    type="number"
                    min={1}
                    value={stop.day}
                    onChange={e =>
                      setStops(prev =>
                        prev.map((s, i) =>
                          i === idx ? { ...s, day: Math.max(1, Number(e.target.value) || 1) } : s
                        )
                      )
                    }
                    className="w-12 px-1.5 py-0.5 rounded bg-white border border-[#E6EAF2] text-xs font-semibold text-center"
                  />
                  <span>• km</span>
                  <input
                    type="number"
                    min={0}
                    value={stop.km}
                    onChange={e =>
                      setStops(prev =>
                        prev.map((s, i) =>
                          i === idx ? { ...s, km: Math.max(0, Number(e.target.value) || 0) } : s
                        )
                      )
                    }
                    className="w-16 px-1.5 py-0.5 rounded bg-white border border-[#E6EAF2] text-xs font-semibold text-center"
                  />
                  {stop.image && (
                    <button
                      type="button"
                      onClick={() =>
                        setStops(prev =>
                          prev.map((s, i) => (i === idx ? { ...s, image: undefined } : s))
                        )
                      }
                      className="text-red-500 font-semibold hover:underline ml-1 cursor-pointer"
                    >
                      Remove Photo
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <label
                  title="Upload photo for Polaroid popup"
                  onClick={(e) => {
                    if (!isPermissionGranted('media')) {
                      e.preventDefault()
                      const input = e.currentTarget.querySelector('input[type="file"]') as HTMLInputElement | null
                      runWithMediaPermission(
                        () => input?.click(),
                        'Allow TravelMate to access your photos to upload Polaroid stop photos.'
                      )
                    }
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E6EAF2] hover:border-[#0072FF] text-[#0072FF] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>Photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => handleUploadStopPhoto(idx, e.target.files?.[0])}
                  />
                </label>
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveStop(idx, -1)}
                  className="w-7 h-7 rounded-lg bg-white border border-[#E6EAF2] text-xs font-bold disabled:opacity-30 cursor-pointer"
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={idx === stops.length - 1}
                  onClick={() => moveStop(idx, 1)}
                  className="w-7 h-7 rounded-lg bg-white border border-[#E6EAF2] text-xs font-bold disabled:opacity-30 cursor-pointer"
                >
                  ↓
                </button>
                {stops.length > 2 && (
                  <button
                    type="button"
                    onClick={() => removeStop(idx)}
                    title="Delete stop"
                    className="w-7 h-7 rounded-lg bg-white border border-[#E6EAF2] text-red-500 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
