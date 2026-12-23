import { useEffect, useRef, useState, useCallback } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

// TravelMate branding
const COLORS = {
  ocean: '#05070F',
  landVisited: '#00C6FF',
  landDefault: '#0F172A',
  landPlanned: '#FFFFFF',
  routeActive: '#00C6FF',
  routePlanned: 'rgba(255,255,255,0.35)',
  home: '#00FF88',
};

export type TripLocation = {
  id: string;
  lat: number;
  lng: number;
  name: string;
  country_code: string;
  visited: boolean;
  planned: boolean;
  trip_id: string;
  order_index: number;
  photo_url?: string;
};

export type Props = {
  locations: TripLocation[];
  onSelectCountry?: (iso: string) => void;
  onSelectLocation?: (loc: TripLocation) => void;
  onSelectTrip?: (tripId: string) => void;
};

export default function TravelGlobe({ locations, onSelectCountry, onSelectLocation, onSelectTrip }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);

  // Derive visited countries from REAL data only
  const visitedCountryCodes = [...new Set(locations.filter((l) => l.visited).map((l) => l.country_code))];

  const resetView = useCallback(() => {
    mapRef.current?.flyTo({ center: [78, 22], zoom: 1.5, pitch: 15, bearing: 0, duration: 1200 });
  }, []);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    try {
      (maplibregl as any).setWorkerUrl?.('/maplibre-gl-worker.js');
    } catch {
      // ignore
    }

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [78, 22],
      zoom: 1.5,
      projection: { type: 'globe' },
      attributionControl: false,
    } as any);
    mapRef.current = map;

    map.on('load', () => {

      // Routes - chronological route line connecting the travel steps
      const sorted = [...locations].sort((a, b) => a.order_index - b.order_index);
      const routeFeatures = sorted
        .filter((l) => l.visited)
        .slice(0, -1)
        .map((curr, idx, arr) => {
          const next = arr[idx + 1];
          return next
            ? {
                type: 'Feature' as const,
                properties: { trip_id: curr.trip_id, status: 'visited' },
                geometry: {
                  type: 'LineString' as const,
                  coordinates: [
                    [curr.lng, curr.lat],
                    [next.lng, next.lat],
                  ],
                },
              }
            : null;
        })
        .filter(Boolean);

      try {
        map.addSource('routes', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: routeFeatures as any },
        });

        map.addLayer({
          id: 'routes-visited',
          type: 'line',
          source: 'routes',
          paint: {
            'line-color': COLORS.routeActive,
            'line-width': 3,
            'line-opacity': 0.9,
          },
        });
      } catch {
        // ignore
      }

      // Pins Layer
      try {
        map.addSource('pins', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: locations.map((l) => ({
              type: 'Feature' as const,
              properties: { ...l },
              geometry: { type: 'Point' as const, coordinates: [l.lng, l.lat] },
            })),
          },
        });

        map.addLayer({
          id: 'pins-circle',
          type: 'circle',
          source: 'pins',
          paint: {
            'circle-radius': ['case', ['==', ['get', 'visited'], true], 8, 6],
            'circle-color': [
              'case',
              ['==', ['get', 'visited'], true],
              COLORS.landVisited,
              ['==', ['get', 'planned'], true],
              '#fff',
              COLORS.landDefault,
            ],
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#fff',
          },
        });
      } catch {
        // ignore
      }

      setMapLoaded(true);
    });

    map.on('click', 'countries-visited', (e: any) => {
      const feat = e.features?.[0] as any;
      const iso = feat?.properties?.iso_3166_1_alpha_2;
      if (iso && onSelectCountry) onSelectCountry(iso);
    });

    map.on('click', 'pins-circle', (e: any) => {
      const feat = e.features?.[0] as any;
      const props = feat?.properties as TripLocation | undefined;
      if (props && onSelectLocation) onSelectLocation(props);
    });

    const ro = new ResizeObserver(() => map.resize());
    if (containerRef.current) ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, [visitedCountryCodes.join(','), onSelectCountry, onSelectLocation]);

  return (
    <div className="relative w-full h-full bg-[#05070F] overflow-hidden select-none">
      <div ref={containerRef} className="absolute inset-0 w-full h-full" />

      {!mapLoaded && (
        <div className="absolute inset-0 flex items-center justify-center text-white/60 text-sm gap-2">
          <div className="w-5 h-5 border-2 border-[#00C6FF] border-t-transparent rounded-full animate-spin"></div>
          Loading Polarsteps map…
        </div>
      )}

      {locations.length === 0 && mapLoaded && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#05070F]/80 backdrop-blur text-white p-6 text-center">
          <div className="text-[48px] mb-3">🌍</div>
          <h3 className="text-[18px] font-bold">No trips yet</h3>
          <p className="text-[13px] text-white/60 mt-1 max-w-[280px]">
            Your Polarsteps map is ready. Create your first trip to start mapping your journey.
          </p>
          <button
            onClick={() => onSelectTrip?.('new')}
            className="mt-4 px-5 py-2.5 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white text-[13px] font-bold"
          >
            + Plan AI Trip
          </button>
        </div>
      )}

      {/* Legend - Polarsteps style */}
      <div className="absolute left-3 top-3 z-10 rounded-[14px] bg-[rgba(15,23,42,0.92)] backdrop-blur border border-white/10 px-3 py-2 flex items-center gap-3 text-[11px] text-white shadow-xl">
        <span className="flex items-center gap-1.5 font-medium">
          <span className="w-2.5 h-2.5 rounded-full bg-[#00C6FF]"></span>
          Visited Step
        </span>
        <span className="flex items-center gap-1.5 font-medium">
          <span className="w-2.5 h-2.5 rounded-full bg-white border border-gray-400"></span>
          Wishlist
        </span>
        <span className="flex items-center gap-1.5 font-medium">
          <span className="w-3.5 h-0.5 bg-[#00C6FF] rounded"></span>
          Travel Path
        </span>
      </div>

      {/* Controls */}
      <div className="absolute right-3 bottom-6 z-10 flex flex-col gap-2">
        <button
          onClick={() => mapRef.current?.zoomIn()}
          aria-label="Zoom in"
          className="w-9 h-9 rounded-full bg-black/70 text-white backdrop-blur border border-white/10 hover:bg-black/90 active:scale-95 transition-all flex items-center justify-center font-bold text-lg shadow-lg"
        >
          +
        </button>
        <button
          onClick={() => mapRef.current?.zoomOut()}
          aria-label="Zoom out"
          className="w-9 h-9 rounded-full bg-black/70 text-white backdrop-blur border border-white/10 hover:bg-black/90 active:scale-95 transition-all flex items-center justify-center font-bold text-lg shadow-lg"
        >
          −
        </button>
        <button
          onClick={resetView}
          aria-label="Reset view"
          className="w-9 h-9 rounded-full bg-black/70 text-white backdrop-blur border border-white/10 hover:bg-black/90 active:scale-95 transition-all flex items-center justify-center text-sm shadow-lg"
        >
          ↺
        </button>
      </div>
    </div>
  );
}
