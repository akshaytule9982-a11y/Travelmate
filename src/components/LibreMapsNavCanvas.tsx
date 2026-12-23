import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { ensureMapLibreWorker } from '../lib/maplibreWorker'
import {
  ComputedRoute,
  MapLayerMode,
  NavPoint,
  TravelMode,
  buildInstantEstimatedRoute,
  fetchOsrmRoute,
  getCachedOsrmRoute,
  getRouteCacheKey,
} from '../lib/navigationRouting'

interface LibreMapsNavCanvasProps {
  waypoints: NavPoint[]
  nearbyPins?: NavPoint[]
  userLocation: { lat: number; lng: number; heading?: number | null } | null
  travelingRoadLabel?: string | null
  travelingLocalityLabel?: string | null
  travelMode: TravelMode
  layer: MapLayerMode
  is3D: boolean
  isNavigating: boolean
  fitBoundsSignal: number
  recenterUserSignal: number
  resetNorthSignal?: number
  zoomDeltaSignal: { seq: number; delta: number }
  focusCoordSignal?: { lat: number; lng: number; seq: number } | null
  activeManeuverCoord?: [number, number] | null
  onSelectStop?: (stop: NavPoint) => void
  onSelectNearbyPin?: (pin: NavPoint) => void
  onMapClick?: (lat: number, lng: number) => void
  onBearingChange?: (bearing: number) => void
  onCenterChange?: (center: { lat: number; lng: number }) => void
  onRouteComputed?: (route: ComputedRoute) => void
}

const OPENFREEMAP_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'
const OPENFREEMAP_PLANET_SOURCE = {
  type: 'vector',
  url: 'https://tiles.openfreemap.org/planet',
}

const ROAD_NAME_EXPR: any = [
  'coalesce',
  ['get', 'name:en'],
  ['get', 'name_en'],
  ['get', 'name:latin'],
  ['get', 'name'],
  ['get', 'ref'],
]

const PLACE_NAME_EXPR: any = [
  'coalesce',
  ['get', 'name:en'],
  ['get', 'name_en'],
  ['get', 'name:latin'],
  ['get', 'name'],
]

function buildVectorDetailOverlayLayers(isDarkSurface: boolean): any[] {
  const textColor = isDarkSurface ? '#F8FAFC' : '#1E293B'
  const minorColor = isDarkSurface ? '#E2E8F0' : '#334155'
  const placeColor = isDarkSurface ? '#FFFFFF' : '#0F172A'
  const poiColor = isDarkSurface ? '#CBD5E1' : '#475569'
  const halo = isDarkSurface ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.94)'

  return [
    {
      id: 'tm-vec-roads-major',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'transportation_name',
      minzoom: 7.5,
      filter: [
        'match',
        ['get', 'class'],
        ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'],
        true,
        false,
      ],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 180,
        'text-field': ROAD_NAME_EXPR,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 8, 10.5, 13, 12.5, 17, 14.5],
        'text-max-angle': 35,
      },
      paint: {
        'text-color': textColor,
        'text-halo-color': halo,
        'text-halo-width': 2,
      },
    },
    {
      id: 'tm-vec-roads-minor',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'transportation_name',
      minzoom: 11.2,
      filter: [
        'match',
        ['get', 'class'],
        ['minor', 'residential', 'service', 'track', 'unclassified', 'living_street'],
        true,
        false,
      ],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 150,
        'text-field': ROAD_NAME_EXPR,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 11.2, 10, 15, 12, 18, 14],
        'text-max-angle': 35,
      },
      paint: {
        'text-color': minorColor,
        'text-halo-color': halo,
        'text-halo-width': 1.8,
      },
    },
    {
      id: 'tm-vec-roads-lanes',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'transportation_name',
      minzoom: 12.5,
      filter: [
        'match',
        ['get', 'class'],
        ['path', 'track', 'pedestrian', 'footway', 'cycleway', 'steps'],
        true,
        false,
      ],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 140,
        'text-field': ROAD_NAME_EXPR,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 12.5, 9.5, 16, 11.5],
        'text-max-angle': 35,
      },
      paint: {
        'text-color': minorColor,
        'text-halo-color': halo,
        'text-halo-width': 1.6,
      },
    },
    {
      id: 'tm-vec-localities',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      minzoom: 8,
      filter: [
        'match',
        ['get', 'class'],
        ['hamlet', 'suburb', 'quarter', 'neighbourhood', 'isolated_dwelling'],
        true,
        false,
      ],
      layout: {
        'text-field': PLACE_NAME_EXPR,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 8, 10.5, 13, 12.5, 16, 14],
        'text-optional': true,
      },
      paint: {
        'text-color': placeColor,
        'text-halo-color': halo,
        'text-halo-width': 2,
      },
    },
    {
      id: 'tm-vec-villages',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      minzoom: 7.5,
      filter: ['==', ['get', 'class'], 'village'],
      layout: {
        'text-field': PLACE_NAME_EXPR,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 7.5, 11, 12, 13, 16, 15],
        'text-optional': true,
      },
      paint: {
        'text-color': placeColor,
        'text-halo-color': halo,
        'text-halo-width': 2,
      },
    },
    {
      id: 'tm-vec-towns',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      minzoom: 5.5,
      filter: ['match', ['get', 'class'], ['town', 'city'], true, false],
      layout: {
        'text-field': PLACE_NAME_EXPR,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 6, 11.5, 11, 14, 15, 16],
        'text-optional': true,
      },
      paint: {
        'text-color': placeColor,
        'text-halo-color': halo,
        'text-halo-width': 2.2,
      },
    },
    {
      id: 'tm-vec-pois',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'poi',
      minzoom: 12.2,
      layout: {
        'text-field': PLACE_NAME_EXPR,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 12.2, 10, 16, 11.5],
        'text-max-width': 10,
        'text-optional': true,
      },
      paint: {
        'text-color': poiColor,
        'text-halo-color': halo,
        'text-halo-width': 1.6,
      },
    },
  ]
}

const ESRI_STREET_STYLE: any = {
  version: 8,
  glyphs: OPENFREEMAP_GLYPHS,
  sources: {
    'esri-street': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
    },
    openmaptiles: OPENFREEMAP_PLANET_SOURCE,
  },
  layers: [
    { id: 'street-layer', type: 'raster', source: 'esri-street', minzoom: 0, maxzoom: 19 },
    ...buildVectorDetailOverlayLayers(false),
  ],
}

function getMapStyle(layer: MapLayerMode, isDark: boolean): string | Record<string, unknown> {
  if (layer === 'satellite') {
    return {
      version: 8,
      glyphs: OPENFREEMAP_GLYPHS,
      sources: {
        'esri-sat': {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
        },
        'esri-roads': {
          type: 'raster',
          tiles: [
            'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
        },
        openmaptiles: OPENFREEMAP_PLANET_SOURCE,
      },
      layers: [
        { id: 'sat-layer', type: 'raster', source: 'esri-sat', minzoom: 0, maxzoom: 19 },
        {
          id: 'sat-roads',
          type: 'raster',
          source: 'esri-roads',
          minzoom: 0,
          maxzoom: 19,
          paint: { 'raster-opacity': 0.78 },
        },
        ...buildVectorDetailOverlayLayers(true),
      ],
    }
  }
  if (layer === 'terrain') {
    return {
      version: 8,
      glyphs: OPENFREEMAP_GLYPHS,
      sources: {
        'esri-topo': {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
        },
        openmaptiles: OPENFREEMAP_PLANET_SOURCE,
      },
      layers: [
        { id: 'topo-layer', type: 'raster', source: 'esri-topo', minzoom: 0, maxzoom: 19 },
        ...buildVectorDetailOverlayLayers(false),
      ],
    }
  }
  return isDark
    ? 'https://tiles.openfreemap.org/styles/dark'
    : 'https://tiles.openfreemap.org/styles/liberty'
}

function createPinElement(
  kind: 'origin' | 'stop' | 'destination' | 'nearby',
  index: number,
  label?: string
): HTMLElement {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = 'cursor-pointer focus:outline-none group'
  if (label) el.title = label

  if (kind === 'destination') {
    el.style.cssText =
      'width:36px;height:44px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 6px 14px rgba(15,23,42,0.34));'
    el.innerHTML = `<svg width="34" height="42" viewBox="0 0 34 42" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M17 0C7.611 0 0 7.611 0 17c0 11.2 14.9 23.9 16 24.8a1.5 1.5 0 0 0 2 0C19.1 40.9 34 28.2 34 17 34 7.611 26.389 0 17 0Z" fill="#EF4444"/><circle cx="17" cy="16.5" r="6.5" fill="#FFFFFF"/><circle cx="17" cy="16.5" r="2.6" fill="#EF4444"/></svg>`
    return el
  }

  if (kind === 'origin') {
    el.style.cssText =
      'width:20px;height:20px;border-radius:9999px;background:#0A84FF;border:3.5px solid #FFFFFF;box-shadow:0 3px 12px rgba(10,132,255,0.45);'
    return el
  }

  if (kind === 'nearby') {
    el.style.cssText =
      'width:26px;height:26px;border-radius:9999px;background:#0F172A;color:#FFFFFF;border:2.5px solid #FFFFFF;box-shadow:0 4px 12px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;font-family:"Plus Jakarta Sans",sans-serif;'
    el.innerHTML =
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="10" r="3"/><path d="M12 2a8 8 0 0 0-8 8c0 5.4 7 11.5 7.4 11.8a1 1 0 0 0 1.2 0C13 21.5 20 15.4 20 10a8 8 0 0 0-8-8Z"/></svg>'
    return el
  }

  el.style.cssText =
    'width:24px;height:24px;border-radius:9999px;background:#0F172A;color:#FFFFFF;border:2px solid #FFFFFF;box-shadow:0 3px 10px rgba(15,23,42,0.34);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;font-family:"Plus Jakarta Sans",sans-serif;'
  el.textContent = String(index + 1)
  return el
}

function getFirstSymbolLayerId(map: maplibregl.Map): string | undefined {
  const layers = map.getStyle()?.layers
  if (!Array.isArray(layers)) return undefined
  const match = layers.find(l => l.type === 'symbol')
  return match?.id
}

function sync3DBuildingsLayer(map: maplibregl.Map, isDark: boolean, visible: boolean) {
  try {
    const existingId = 'travelmate-3d-buildings'
    if (map.getLayer(existingId)) {
      map.setLayoutProperty(existingId, 'visibility', visible ? 'visible' : 'none')
      return
    }
    if (!visible) return

    const style = map.getStyle()
    const layers = style?.layers
    if (!Array.isArray(layers)) return

    const bldgLayer: any = layers.find(
      (l: any) =>
        typeof l['source-layer'] === 'string' &&
        l['source-layer'].toLowerCase().includes('building') &&
        l.source
    )
    if (!bldgLayer) return

    const beforeId = getFirstSymbolLayerId(map)
    map.addLayer(
      {
        id: existingId,
        source: bldgLayer.source,
        'source-layer': bldgLayer['source-layer'],
        type: 'fill-extrusion',
        minzoom: 14,
        layout: {
          visibility: 'visible',
        },
        paint: {
          'fill-extrusion-color': isDark ? '#334155' : '#CBD5E1',
          'fill-extrusion-height': [
            'coalesce',
            ['get', 'render_height'],
            ['get', 'height'],
            14,
          ],
          'fill-extrusion-base': [
            'coalesce',
            ['get', 'render_min_height'],
            ['get', 'min_height'],
            0,
          ],
          'fill-extrusion-opacity': isDark ? 0.65 : 0.55,
        },
      },
      beforeId
    )
  } catch {
    // Raster / custom styles without vector building layer gracefully ignore 3D extrusion
  }
}

function enhanceAppleMapsLabels(map: maplibregl.Map, isDark: boolean) {
  const halo = isDark ? '#18181B' : '#FFFFFF'
  const roadColor = isDark ? '#E4E4E7' : '#2C2C2E'
  const areaColor = isDark ? '#F4F4F5' : '#1C1C1E'
  const poiColor = isDark ? '#D4D4D8' : '#3A3A3C'

  const tune = (id: string, fn: () => void) => {
    try {
      if (map.getLayer(id)) fn()
    } catch {}
  }

  tune('highway-name-major', () => {
    map.setLayerZoomRange('highway-name-major', 7, 24)
    map.setFilter('highway-name-major', [
      'match',
      ['get', 'class'],
      ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'],
      true,
      false,
    ])
    map.setLayoutProperty('highway-name-major', 'symbol-spacing', 180)
    map.setLayoutProperty('highway-name-major', 'text-field', ROAD_NAME_EXPR)
    map.setLayoutProperty('highway-name-major', 'text-size', [
      'interpolate',
      ['linear'],
      ['zoom'],
      7.5,
      10.5,
      12,
      12.5,
      15,
      14,
      18,
      15.5,
    ])
    map.setPaintProperty('highway-name-major', 'text-color', roadColor)
    map.setPaintProperty('highway-name-major', 'text-halo-color', halo)
    map.setPaintProperty('highway-name-major', 'text-halo-width', 1.8)
  })

  tune('highway-shield-non-us', () => {
    map.setLayerZoomRange('highway-shield-non-us', 6.5, 24)
  })

  tune('highway-shield-us-interstate', () => {
    map.setLayerZoomRange('highway-shield-us-interstate', 6.5, 24)
  })

  tune('highway-name-minor', () => {
    map.setLayerZoomRange('highway-name-minor', 11.2, 24)
    map.setFilter('highway-name-minor', [
      'match',
      ['get', 'class'],
      ['minor', 'residential', 'service', 'track', 'unclassified', 'living_street'],
      true,
      false,
    ])
    map.setLayoutProperty('highway-name-minor', 'symbol-spacing', 150)
    map.setLayoutProperty('highway-name-minor', 'text-field', ROAD_NAME_EXPR)
    map.setLayoutProperty('highway-name-minor', 'text-size', [
      'interpolate',
      ['linear'],
      ['zoom'],
      11.2,
      10.5,
      15,
      12.5,
      18,
      14.5,
    ])
    map.setPaintProperty('highway-name-minor', 'text-color', roadColor)
    map.setPaintProperty('highway-name-minor', 'text-halo-color', halo)
    map.setPaintProperty('highway-name-minor', 'text-halo-width', 1.5)
  })

  tune('highway-name-path', () => {
    map.setLayerZoomRange('highway-name-path', 12.5, 24)
    map.setFilter('highway-name-path', [
      'match',
      ['get', 'class'],
      ['path', 'track', 'pedestrian', 'footway', 'cycleway', 'steps'],
      true,
      false,
    ])
    map.setLayoutProperty('highway-name-path', 'symbol-spacing', 140)
    map.setLayoutProperty('highway-name-path', 'text-field', ROAD_NAME_EXPR)
    map.setPaintProperty('highway-name-path', 'text-color', roadColor)
    map.setPaintProperty('highway-name-path', 'text-halo-color', halo)
    map.setPaintProperty('highway-name-path', 'text-halo-width', 1.3)
  })

  tune('road_one_way_arrow', () => {
    map.setLayerZoomRange('road_one_way_arrow', 13.5, 24)
  })

  tune('road_one_way_arrow_opposite', () => {
    map.setLayerZoomRange('road_one_way_arrow_opposite', 13.5, 24)
  })

  tune('label_other', () => {
    map.setLayerZoomRange('label_other', 8.0, 24)
    map.setLayoutProperty('label_other', 'text-transform', 'none')
    map.setLayoutProperty('label_other', 'text-optional', true)
    map.setLayoutProperty('label_other', 'text-size', [
      'interpolate',
      ['linear'],
      ['zoom'],
      8.5,
      10.8,
      13,
      12.5,
      16,
      14,
    ])
    map.setPaintProperty('label_other', 'text-color', areaColor)
    map.setPaintProperty('label_other', 'text-halo-color', halo)
    map.setPaintProperty('label_other', 'text-halo-width', 1.8)
  })

  tune('label_village', () => {
    map.setLayerZoomRange('label_village', 7.5, 24)
    map.setLayoutProperty('label_village', 'text-optional', true)
    map.setLayoutProperty('label_village', 'text-size', [
      'interpolate',
      ['linear'],
      ['zoom'],
      8,
      11.5,
      13,
      13.5,
      16,
      15,
    ])
    map.setPaintProperty('label_village', 'text-color', areaColor)
    map.setPaintProperty('label_village', 'text-halo-color', halo)
    map.setPaintProperty('label_village', 'text-halo-width', 1.8)
  })

  tune('label_town', () => {
    map.setLayerZoomRange('label_town', 5.5, 24)
    map.setPaintProperty('label_town', 'text-color', areaColor)
    map.setPaintProperty('label_town', 'text-halo-color', halo)
    map.setPaintProperty('label_town', 'text-halo-width', 1.8)
  })

  tune('poi_transit', () => {
    map.setLayerZoomRange('poi_transit', 10.5, 24)
    map.setPaintProperty('poi_transit', 'text-color', poiColor)
    map.setPaintProperty('poi_transit', 'text-halo-color', halo)
  })

  tune('poi_r1', () => {
    map.setLayerZoomRange('poi_r1', 11.5, 24)
    map.setPaintProperty('poi_r1', 'text-color', poiColor)
    map.setPaintProperty('poi_r1', 'text-halo-color', halo)
    map.setPaintProperty('poi_r1', 'text-halo-width', 1.5)
  })

  tune('poi_r7', () => {
    map.setLayerZoomRange('poi_r7', 12.5, 24)
    map.setPaintProperty('poi_r7', 'text-color', poiColor)
    map.setPaintProperty('poi_r7', 'text-halo-color', halo)
    map.setPaintProperty('poi_r7', 'text-halo-width', 1.5)
  })

  tune('poi_r20', () => {
    map.setLayerZoomRange('poi_r20', 13.5, 24)
    map.setPaintProperty('poi_r20', 'text-color', poiColor)
    map.setPaintProperty('poi_r20', 'text-halo-color', halo)
    map.setPaintProperty('poi_r20', 'text-halo-width', 1.5)
  })

  tune('highway_name_motorway', () => {
    map.setLayerZoomRange('highway_name_motorway', 7.5, 24)
    map.setPaintProperty('highway_name_motorway', 'text-color', roadColor)
    map.setPaintProperty('highway_name_motorway', 'text-halo-color', halo)
  })

  tune('highway_name_other', () => {
    map.setLayerZoomRange('highway_name_other', 11.2, 24)
    map.setPaintProperty('highway_name_other', 'text-color', roadColor)
    map.setPaintProperty('highway_name_other', 'text-halo-color', halo)
  })

  tune('place_town', () => {
    map.setLayerZoomRange('place_town', 5.5, 24)
    map.setPaintProperty('place_town', 'text-color', areaColor)
    map.setPaintProperty('place_town', 'text-halo-color', halo)
  })

  tune('place_village', () => {
    map.setLayerZoomRange('place_village', 7.5, 24)
    map.setPaintProperty('place_village', 'text-color', areaColor)
    map.setPaintProperty('place_village', 'text-halo-color', halo)
  })

  tune('place_suburb', () => {
    map.setLayerZoomRange('place_suburb', 8.5, 24)
    map.setPaintProperty('place_suburb', 'text-color', areaColor)
    map.setPaintProperty('place_suburb', 'text-halo-color', halo)
  })

  tune('place_other', () => {
    map.setLayerZoomRange('place_other', 8.0, 24)
    map.setPaintProperty('place_other', 'text-color', areaColor)
    map.setPaintProperty('place_other', 'text-halo-color', halo)
  })

  try {
    if (map.getStyle()?.sources?.openmaptiles && !map.getLayer('tm-housenumbers')) {
      map.addLayer({
        id: 'tm-housenumbers',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'housenumber',
        minzoom: 16.5,
        layout: {
          'text-field': ['to-string', ['get', 'housenumber']],
          'text-font': ['Noto Sans Regular'],
          'text-size': 10.5,
          'text-optional': true,
        },
        paint: {
          'text-color': poiColor,
          'text-halo-color': halo,
          'text-halo-width': 1.2,
        },
      })
    }
  } catch {}
}

export default function LibreMapsNavCanvas({
  waypoints,
  nearbyPins = [],
  userLocation,
  travelingRoadLabel = null,
  travelingLocalityLabel = null,
  travelMode,
  layer,
  is3D,
  isNavigating,
  fitBoundsSignal,
  recenterUserSignal,
  resetNorthSignal = 0,
  zoomDeltaSignal,
  focusCoordSignal = null,
  activeManeuverCoord = null,
  onSelectStop,
  onSelectNearbyPin,
  onMapClick,
  onBearingChange,
  onCenterChange,
  onRouteComputed,
}: LibreMapsNavCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const stopMarkersRef = useRef<maplibregl.Marker[]>([])
  const nearbyMarkersRef = useRef<maplibregl.Marker[]>([])
  const userMarkerRef = useRef<maplibregl.Marker | null>(null)
  const userConeRef = useRef<HTMLDivElement | null>(null)
  const userRoadBadgeRef = useRef<HTMLDivElement | null>(null)
  const activeRouteRef = useRef<ComputedRoute | null>(null)
  const styleLoadedRef = useRef(false)
  const fallbackUsedRef = useRef(false)
  const hasCenteredOnUserRef = useRef(false)
  const lastRecenterSignalRef = useRef(0)
  const lastFitSignalRef = useRef(0)
  const userInteractedRef = useRef(false)
  const is3DRef = useRef(is3D || isNavigating)
  const onMapClickRef = useRef(onMapClick)
  const onBearingChangeRef = useRef(onBearingChange)
  const onCenterChangeRef = useRef(onCenterChange)

  useEffect(() => {
    is3DRef.current = is3D || isNavigating
  }, [is3D, isNavigating])

  useEffect(() => {
    onMapClickRef.current = onMapClick
  }, [onMapClick])

  useEffect(() => {
    onBearingChangeRef.current = onBearingChange
  }, [onBearingChange])

  useEffect(() => {
    onCenterChangeRef.current = onCenterChange
  }, [onCenterChange])

  const [mapReady, setMapReady] = useState(false)
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  )
  const isDarkRef = useRef(isDark)
  const layerRef = useRef(layer)

  useEffect(() => {
    isDarkRef.current = isDark
  }, [isDark])

  useEffect(() => {
    layerRef.current = layer
  }, [layer])

  useEffect(() => {
    if (typeof document === 'undefined') return
    const obs = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'))
    })
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => obs.disconnect()
  }, [])

  const syncManeuverMarker = (map: maplibregl.Map, coord: [number, number] | null) => {
    if (!styleLoadedRef.current) return
    try {
      const geojson: any = coord
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [coord[1], coord[0]] },
              },
            ],
          }
        : { type: 'FeatureCollection', features: [] }

      const existing = map.getSource('nav-maneuver-pt') as maplibregl.GeoJSONSource | undefined
      if (existing) {
        existing.setData(geojson)
      } else if (coord) {
        map.addSource('nav-maneuver-pt', { type: 'geojson', data: geojson })
        map.addLayer({
          id: 'nav-maneuver-ring',
          type: 'circle',
          source: 'nav-maneuver-pt',
          paint: {
            'circle-radius': 11,
            'circle-color': '#FFFFFF',
            'circle-stroke-color': '#0A84FF',
            'circle-stroke-width': 4,
            'circle-opacity': 0.95,
          },
        })
      }
    } catch {}
  }

  const ensureRoadBoxImage = (map: maplibregl.Map, useDarkBox: boolean): string | undefined => {
    try {
      const id = useDarkBox ? 'tm-road-box-dark' : 'tm-road-box-light'
      if (map.hasImage(id)) return id
      const w = 48
      const h = 26
      const r = 7
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return undefined

      ctx.beginPath()
      ctx.moveTo(1 + r, 1)
      ctx.lineTo(w - 1 - r, 1)
      ctx.quadraticCurveTo(w - 1, 1, w - 1, 1 + r)
      ctx.lineTo(w - 1, h - 1 - r)
      ctx.quadraticCurveTo(w - 1, h - 1, w - 1 - r, h - 1)
      ctx.lineTo(1 + r, h - 1)
      ctx.quadraticCurveTo(1, h - 1, 1, h - 1 - r)
      ctx.lineTo(1, 1 + r)
      ctx.quadraticCurveTo(1, 1, 1 + r, 1)
      ctx.closePath()

      ctx.fillStyle = useDarkBox ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)'
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = useDarkBox ? 'rgba(96, 165, 250, 0.65)' : 'rgba(29, 78, 216, 0.42)'
      ctx.stroke()

      const imgData = ctx.getImageData(0, 0, w, h)
      map.addImage(
        id,
        { width: w, height: h, data: new Uint8Array(imgData.data.buffer) },
        {
          stretchX: [[10, w - 10]],
          stretchY: [[7, h - 7]],
          content: [8, 5, w - 8, h - 5],
          pixelRatio: 1,
        }
      )
      return id
    } catch {
      return undefined
    }
  }

  const ensureRouteArrowImage = (map: maplibregl.Map): string | undefined => {
    try {
      const id = 'tm-route-arrow'
      if (map.hasImage(id)) return id
      const s = 20
      const canvas = document.createElement('canvas')
      canvas.width = s
      canvas.height = s
      const ctx = canvas.getContext('2d')
      if (!ctx) return undefined
      ctx.clearRect(0, 0, s, s)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)'
      ctx.lineWidth = 2.6
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(7, 4.5)
      ctx.lineTo(13.5, 10)
      ctx.lineTo(7, 15.5)
      ctx.stroke()
      const imgData = ctx.getImageData(0, 0, s, s)
      map.addImage(
        id,
        { width: s, height: s, data: new Uint8Array(imgData.data.buffer) },
        { pixelRatio: 1 }
      )
      return id
    } catch {
      return undefined
    }
  }

  const syncRouteLayer = (map: maplibregl.Map, route: ComputedRoute | null) => {
    if (!styleLoadedRef.current) return
    try {
      const emptyCollection: any = { type: 'FeatureCollection', features: [] }
      if (!route || route.geometry.length < 2) {
        if (map.getSource('nav-route')) {
          ;(map.getSource('nav-route') as maplibregl.GeoJSONSource).setData(emptyCollection)
        }
        if (map.getSource('nav-route-road-labels')) {
          ;(map.getSource('nav-route-road-labels') as maplibregl.GeoJSONSource).setData(emptyCollection)
        }
        return
      }

      const geojson: any = {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: route.geometry.map(([lat, lng]) => [lng, lat]),
        },
      }

      const isDashed = Boolean(route.isAirOrLongHaul || route.isPreliminary)
      const isPrelim = Boolean(route.isPreliminary)
      const casingColor = isPrelim ? '#334155' : '#0B4399'
      const lineColor = isPrelim ? '#38BDF8' : '#1A73E8'
      const casingOpacity = isPrelim ? 0.32 : route.isAirOrLongHaul ? 0.42 : 0.94
      const lineOpacity = isPrelim ? 0.68 : 1
      const innerOpacity = isDashed ? 0 : 0.72
      const arrowId = ensureRouteArrowImage(map)

      const existing = map.getSource('nav-route') as maplibregl.GeoJSONSource | undefined
      if (existing) {
        existing.setData(geojson)
        if (map.getLayer('nav-route-casing')) {
          map.setPaintProperty('nav-route-casing', 'line-color', casingColor)
          map.setPaintProperty('nav-route-casing', 'line-opacity', casingOpacity)
        }
        if (map.getLayer('nav-route-line')) {
          map.setPaintProperty('nav-route-line', 'line-color', lineColor)
          map.setPaintProperty('nav-route-line', 'line-opacity', lineOpacity)
          map.setPaintProperty('nav-route-line', 'line-dasharray', isDashed ? [2, 2] : [1, 0])
        }
        if (map.getLayer('nav-route-inner')) {
          map.setPaintProperty('nav-route-inner', 'line-opacity', innerOpacity)
        }
        if (map.getLayer('nav-route-arrows')) {
          map.setPaintProperty('nav-route-arrows', 'icon-opacity', isDashed ? 0 : 0.9)
        }
      } else {
        const beforeId = getFirstSymbolLayerId(map)
        map.addSource('nav-route', { type: 'geojson', data: geojson })
        map.addLayer(
          {
            id: 'nav-route-casing',
            type: 'line',
            source: 'nav-route',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': casingColor,
              'line-width': ['interpolate', ['linear'], ['zoom'], 6, 8, 12, 11.5, 16, 15],
              'line-opacity': casingOpacity,
            },
          },
          beforeId
        )
        map.addLayer(
          {
            id: 'nav-route-line',
            type: 'line',
            source: 'nav-route',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': lineColor,
              'line-width': ['interpolate', ['linear'], ['zoom'], 6, 4.5, 12, 7, 16, 9.5],
              'line-opacity': lineOpacity,
              ...(isDashed ? { 'line-dasharray': [2, 2] } : {}),
            },
          },
          beforeId
        )
        map.addLayer(
          {
            id: 'nav-route-inner',
            type: 'line',
            source: 'nav-route',
            layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: {
              'line-color': '#60A5FA',
              'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.5, 12, 2.3, 16, 3.2],
              'line-opacity': innerOpacity,
            },
          },
          beforeId
        )
        if (arrowId) {
          map.addLayer(
            {
              id: 'nav-route-arrows',
              type: 'symbol',
              source: 'nav-route',
              minzoom: 9,
              layout: {
                'symbol-placement': 'line',
                'symbol-spacing': 90,
                'icon-image': arrowId,
                'icon-size': 0.72,
                'icon-rotation-alignment': 'map',
                'icon-allow-overlap': true,
                'icon-ignore-placement': true,
              },
              paint: {
                'icon-opacity': isDashed ? 0 : 0.9,
              },
            },
            beforeId
          )
        }
      }

      // Render road names & highway shields directly along the route (Google Maps style)
      const labels = !isPrelim && Array.isArray(route.roadLabels) ? route.roadLabels : []
      const labelFeatures = labels.map((item, idx) => ({
        type: 'Feature',
        properties: {
          id: `road-${idx}`,
          label: item.label,
          priority: Math.max(1, 100000 - Math.round(item.distanceMeters || 0)),
        },
        geometry: {
          type: 'Point',
          coordinates: [item.lng, item.lat],
        },
      }))
      const labelsGeoJson: any = {
        type: 'FeatureCollection',
        features: labelFeatures,
      }

      const useDarkBox = isDarkRef.current || layerRef.current === 'satellite'
      const boxImgId = ensureRoadBoxImage(map, useDarkBox)
      const labelTextColor = useDarkBox ? '#F8FAFC' : '#0F172A'
      const labelHaloColor = useDarkBox ? '#0F172A' : '#FFFFFF'

      const existingLabels = map.getSource('nav-route-road-labels') as maplibregl.GeoJSONSource | undefined
      if (existingLabels) {
        existingLabels.setData(labelsGeoJson)
        if (map.getLayer('nav-route-road-shields')) {
          map.setPaintProperty('nav-route-road-shields', 'text-color', labelTextColor)
          map.setPaintProperty('nav-route-road-shields', 'text-halo-color', labelHaloColor)
          if (boxImgId) {
            map.setLayoutProperty('nav-route-road-shields', 'icon-image', boxImgId)
          }
        }
      } else {
        map.addSource('nav-route-road-labels', { type: 'geojson', data: labelsGeoJson })
        map.addLayer({
          id: 'nav-route-road-shields',
          type: 'symbol',
          source: 'nav-route-road-labels',
          layout: {
            'text-field': ['get', 'label'],
            'text-font': ['Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 5, 10.5, 11, 12, 15, 13.5],
            'text-max-width': 15,
            'text-anchor': 'center',
            'text-offset': [0, 0],
            'text-padding': 6,
            'symbol-sort-key': ['get', 'priority'],
            'text-allow-overlap': false,
            'icon-allow-overlap': false,
            'text-ignore-placement': false,
            'icon-ignore-placement': false,
            ...(boxImgId
              ? {
                  'icon-image': boxImgId,
                  'icon-text-fit': 'both',
                  'icon-text-fit-padding': [3, 8, 3, 8],
                }
              : {}),
          },
          paint: {
            'text-color': labelTextColor,
            'text-halo-color': labelHaloColor,
            'text-halo-width': boxImgId ? 0.6 : 2.4,
          },
        })
      }
    } catch {
      // Style swap in progress; style.load / idle will re-sync
    }
  }

  useEffect(() => {
    if (!containerRef.current) return
    const first = waypoints[0] || userLocation || { lat: 20.5937, lng: 78.9629 }
    styleLoadedRef.current = false
    fallbackUsedRef.current = false
    ensureMapLibreWorker()

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getMapStyle(layer, isDark) as any,
      center: [first.lng, first.lat],
      zoom: waypoints.length > 0 || userLocation ? 13.5 : 4.6,
      pitch: is3D ? 52 : 0,
      attributionControl: false,
    })

    map.on('style.load', () => {
      styleLoadedRef.current = true
      enhanceAppleMapsLabels(map, isDarkRef.current)
      sync3DBuildingsLayer(map, isDarkRef.current, is3DRef.current)
      setMapReady(true)
      syncRouteLayer(map, activeRouteRef.current)
    })

    map.on('idle', () => {
      if (
        styleLoadedRef.current &&
        activeRouteRef.current &&
        (!map.getSource('nav-route') || !map.getSource('nav-route-road-labels'))
      ) {
        syncRouteLayer(map, activeRouteRef.current)
      }
    })

    map.on('click', e => {
      onMapClickRef.current?.(e.lngLat.lat, e.lngLat.lng)
    })

    map.on('dragstart', e => {
      if ((e as any).originalEvent) userInteractedRef.current = true
    })

    map.on('zoomstart', e => {
      if ((e as any).originalEvent) userInteractedRef.current = true
    })

    map.on('rotate', () => {
      onBearingChangeRef.current?.(map.getBearing())
    })

    map.on('moveend', () => {
      const c = map.getCenter()
      onCenterChangeRef.current?.({ lat: c.lat, lng: c.lng })
    })

    map.on('error', e => {
      if (!fallbackUsedRef.current && !styleLoadedRef.current && !(e as any)?.sourceId) {
        fallbackUsedRef.current = true
        try {
          map.setStyle(ESRI_STREET_STYLE)
        } catch {}
      }
    })

    const styleFallbackTimer = window.setTimeout(() => {
      if (!fallbackUsedRef.current && !styleLoadedRef.current) {
        fallbackUsedRef.current = true
        try {
          map.setStyle(ESRI_STREET_STYLE)
        } catch {}
      }
    }, 9000)

    mapRef.current = map

    return () => {
      window.clearTimeout(styleFallbackTimer)
      stopMarkersRef.current.forEach(m => m.remove())
      stopMarkersRef.current = []
      nearbyMarkersRef.current.forEach(m => m.remove())
      nearbyMarkersRef.current = []
      userMarkerRef.current?.remove()
      userMarkerRef.current = null
      userConeRef.current = null
      userRoadBadgeRef.current = null
      map.remove()
      mapRef.current = null
      styleLoadedRef.current = false
      setMapReady(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    styleLoadedRef.current = false
    fallbackUsedRef.current = false
    setMapReady(false)
    map.setStyle(getMapStyle(layer, isDark) as any)
  }, [layer, isDark])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const next3D = is3D || isNavigating
    map.easeTo({ pitch: next3D ? 54 : 0, duration: 420 })
    if (styleLoadedRef.current) {
      sync3DBuildingsLayer(map, isDarkRef.current, next3D)
    }
  }, [is3D, isNavigating])

  useEffect(() => {
    const map = mapRef.current
    if (!map || resetNorthSignal === 0) return
    map.easeTo({ bearing: 0, pitch: is3D ? 54 : 0, duration: 400 })
  }, [resetNorthSignal, is3D])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !focusCoordSignal) return
    userInteractedRef.current = true
    syncManeuverMarker(map, [focusCoordSignal.lat, focusCoordSignal.lng])
    map.flyTo({
      center: [focusCoordSignal.lng, focusCoordSignal.lat],
      zoom: Math.max(map.getZoom(), 15),
      duration: 550,
    })
  }, [focusCoordSignal])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (isNavigating) {
      syncManeuverMarker(map, activeManeuverCoord)
    } else if (!focusCoordSignal) {
      syncManeuverMarker(map, null)
    }
  }, [activeManeuverCoord, isNavigating, mapReady, focusCoordSignal])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    stopMarkersRef.current.forEach(m => m.remove())
    stopMarkersRef.current = []

    waypoints.forEach((stop, idx) => {
      const isLast = idx === waypoints.length - 1
      const isOrigin = idx === 0 && waypoints.length > 1
      const kind = isLast ? 'destination' : isOrigin ? 'origin' : 'stop'
      const el = createPinElement(kind, idx, stop.name)

      if (onSelectStop && waypoints.length > 1) {
        el.addEventListener('click', e => {
          e.stopPropagation()
          onSelectStop(stop)
        })
      }

      const marker = new maplibregl.Marker({
        element: el,
        anchor: kind === 'destination' ? 'bottom' : 'center',
      })
        .setLngLat([stop.lng, stop.lat])
        .addTo(map)
      stopMarkersRef.current.push(marker)
    })
  }, [waypoints, onSelectStop])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    nearbyMarkersRef.current.forEach(m => m.remove())
    nearbyMarkersRef.current = []

    nearbyPins.forEach((pin, idx) => {
      const el = createPinElement('nearby', idx, pin.name)
      el.addEventListener('click', e => {
        e.stopPropagation()
        onSelectNearbyPin?.(pin)
      })
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([pin.lng, pin.lat])
        .addTo(map)
      nearbyMarkersRef.current.push(marker)
    })
  }, [nearbyPins, onSelectNearbyPin])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    if (!userLocation) {
      userMarkerRef.current?.remove()
      userMarkerRef.current = null
      userConeRef.current = null
      userRoadBadgeRef.current = null
      return
    }

    if (!userMarkerRef.current) {
      const el = document.createElement('div')
      el.style.cssText =
        'position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;pointer-events:none;'

      const badge = document.createElement('div')
      badge.style.cssText =
        'display:none;position:absolute;bottom:40px;left:50%;transform:translateX(-50%);white-space:nowrap;max-width:240px;overflow:hidden;text-overflow:ellipsis;padding:4px 10px;border-radius:10px;font-family:"Plus Jakarta Sans",sans-serif;font-size:11.5px;font-weight:700;line-height:1.25;letter-spacing:-0.01em;box-shadow:0 6px 18px rgba(15,23,42,0.28);pointer-events:none;'
      userRoadBadgeRef.current = badge

      const cone = document.createElement('div')
      cone.style.cssText =
        'position:absolute;top:-6px;left:50%;width:34px;height:30px;transform:translateX(-50%);transform-origin:50% 30px;background:radial-gradient(ellipse at 50% 100%, rgba(10,132,255,0.45) 0%, rgba(10,132,255,0) 72%);clip-path:polygon(50% 100%, 5% 0%, 95% 0%);opacity:0;transition:transform 0.25s ease, opacity 0.25s ease;'
      userConeRef.current = cone

      const halo = document.createElement('div')
      halo.style.cssText =
        'position:absolute;width:30px;height:30px;border-radius:9999px;background:rgba(10,132,255,0.22);'

      const dot = document.createElement('div')
      dot.style.cssText =
        'position:relative;width:16px;height:16px;border-radius:9999px;background:#0A84FF;border:3px solid #FFFFFF;box-shadow:0 2px 8px rgba(0,0,0,0.34);'

      el.appendChild(badge)
      el.appendChild(cone)
      el.appendChild(halo)
      el.appendChild(dot)

      userMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([userLocation.lng, userLocation.lat])
        .addTo(map)
    } else {
      userMarkerRef.current.setLngLat([userLocation.lng, userLocation.lat])
    }

    if (userConeRef.current) {
      if (typeof userLocation.heading === 'number' && Number.isFinite(userLocation.heading)) {
        userConeRef.current.style.opacity = '1'
        userConeRef.current.style.transform = `translateX(-50%) rotate(${userLocation.heading}deg)`
      } else {
        userConeRef.current.style.opacity = '0'
      }
    }

    const explicitRecenter = recenterUserSignal > lastRecenterSignalRef.current
    if (explicitRecenter) {
      lastRecenterSignalRef.current = recenterUserSignal
      userInteractedRef.current = false
    }

    if (explicitRecenter) {
      map.easeTo({
        center: [userLocation.lng, userLocation.lat],
        zoom: isNavigating ? Math.max(map.getZoom(), 16) : 15,
        bearing:
          isNavigating && typeof userLocation.heading === 'number'
            ? userLocation.heading
            : map.getBearing(),
        duration: 500,
      })
    } else if (isNavigating && !userInteractedRef.current) {
      map.easeTo({
        center: [userLocation.lng, userLocation.lat],
        zoom: Math.max(map.getZoom(), 16),
        bearing:
          typeof userLocation.heading === 'number'
            ? userLocation.heading
            : map.getBearing(),
        duration: 500,
      })
    } else if (!hasCenteredOnUserRef.current && waypoints.length === 0 && !userInteractedRef.current) {
      hasCenteredOnUserRef.current = true
      map.flyTo({ center: [userLocation.lng, userLocation.lat], zoom: 14.5, duration: 700 })
    }
  }, [userLocation, isNavigating, recenterUserSignal])

  useEffect(() => {
    const badge = userRoadBadgeRef.current
    if (!badge) return
    const road = (travelingRoadLabel || '').trim()
    if (!road) {
      badge.style.display = 'none'
      return
    }
    const locality = (travelingLocalityLabel || '').trim()
    const useDarkBadge = isDark || layer === 'satellite'
    badge.style.display = 'block'
    badge.style.background = useDarkBadge ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)'
    badge.style.color = useDarkBadge ? '#F8FAFC' : '#0F172A'
    badge.style.border = useDarkBadge
      ? '1.5px solid rgba(56, 189, 248, 0.65)'
      : '1.5px solid rgba(10, 132, 255, 0.45)'
    badge.textContent = locality && locality.toLowerCase() !== road.toLowerCase() ? `${road} · ${locality}` : road
  }, [travelingRoadLabel, travelingLocalityLabel, isDark, layer, userLocation])

  const fitMapToCoords = (map: maplibregl.Map, coords: [number, number][]) => {
    if (coords.length === 0) return
    if (coords.length === 1) {
      map.flyTo({ center: [coords[0][1], coords[0][0]], zoom: 13.5, duration: 600 })
      return
    }
    const w = containerRef.current?.clientWidth || 800
    const h = containerRef.current?.clientHeight || 640
    const isDesktopRail = w >= 640
    const bounds = new maplibregl.LngLatBounds()
    coords.forEach(([lat, lng]) => bounds.extend([lng, lat]))
    map.fitBounds(bounds, {
      padding: {
        top: Math.min(84, Math.round(h * 0.14)),
        bottom: isDesktopRail ? 56 : Math.min(260, Math.round(h * 0.42)),
        left: isDesktopRail ? 430 : 36,
        right: 68,
      },
      duration: 650,
      maxZoom: 14.5,
    })
  }

  const routeKey = waypoints.length >= 2 ? getRouteCacheKey(waypoints, travelMode) : ''

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false

    const run = async () => {
      const map = mapRef.current
      if (waypoints.length < 2) {
        activeRouteRef.current = null
        onRouteComputed?.({
          distanceMeters: 0,
          durationSeconds: 0,
          geometry: waypoints[0] ? [[waypoints[0].lat, waypoints[0].lng]] : [],
          steps: [],
          source: 'direct',
        })
        if (map) syncRouteLayer(map, null)
        return
      }

      const cached = getCachedOsrmRoute(waypoints, travelMode)
      if (cached) {
        activeRouteRef.current = cached
        onRouteComputed?.(cached)
        if (map) {
          syncRouteLayer(map, cached)
          if (!isNavigating && !userInteractedRef.current && cached.geometry.length >= 2) {
            fitMapToCoords(map, cached.geometry)
          }
        }
        return
      }

      // Immediately emit calibrated road estimate & draw preliminary route (<1ms)
      const prelim = buildInstantEstimatedRoute(waypoints, travelMode)
      activeRouteRef.current = prelim
      onRouteComputed?.(prelim)
      if (map) {
        syncRouteLayer(map, prelim)
        if (!isNavigating && !userInteractedRef.current && prelim.geometry.length >= 2) {
          fitMapToCoords(map, prelim.geometry)
        }
      }

      if (!prelim.isPreliminary) {
        return
      }

      const route = await fetchOsrmRoute(waypoints, travelMode, controller.signal)
      if (cancelled || controller.signal.aborted) return
      activeRouteRef.current = route
      onRouteComputed?.(route)

      const currentMap = mapRef.current
      if (currentMap) {
        syncRouteLayer(currentMap, route)
        if (!isNavigating && !userInteractedRef.current && route.geometry.length >= 2) {
          fitMapToCoords(currentMap, route.geometry)
        }
      }
    }
    void run()
    return () => {
      cancelled = true
      controller.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const explicitFit = fitBoundsSignal > lastFitSignalRef.current
    if (explicitFit) {
      lastFitSignalRef.current = fitBoundsSignal
      userInteractedRef.current = false
    } else if (isNavigating) {
      return
    } else {
      userInteractedRef.current = false
    }

    if (waypoints.length === 0) {
      if (userLocation && fitBoundsSignal > 1) {
        map.flyTo({ center: [userLocation.lng, userLocation.lat], zoom: 14.5, duration: 600 })
      }
      return
    }
    if (waypoints.length === 1) {
      map.flyTo({ center: [waypoints[0].lng, waypoints[0].lat], zoom: 14, duration: 600 })
      return
    }
    const routeCoords =
      activeRouteRef.current && activeRouteRef.current.geometry.length >= 2
        ? activeRouteRef.current.geometry
        : waypoints.map(w => [w.lat, w.lng] as [number, number])
    fitMapToCoords(map, routeCoords)
  }, [waypoints, fitBoundsSignal, mapReady, isNavigating])

  useEffect(() => {
    const map = mapRef.current
    if (!map || zoomDeltaSignal.seq === 0) return
    userInteractedRef.current = true
    map.easeTo({
      zoom: Math.max(1.5, Math.min(19, map.getZoom() + zoomDeltaSignal.delta)),
      duration: 220,
    })
  }, [zoomDeltaSignal])

  return (
    <div className="relative w-full h-full bg-[#F8F4F0] dark:bg-zinc-950">
      <div ref={containerRef} className="w-full h-full" />
    </div>
  )
}
