import { useEffect, useRef, useState, useCallback } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { ensureMapLibreWorker } from '../lib/maplibreWorker';
import { GlobePlace } from '../data/globePlaces';

export type PolarstepsTrip = {
  id: number;
  name: string;
  lat: number;
  lng: number;
  country: string;
  date: string;
  kmFromPrev: number;
  coverImage?: string;
};

// Real TravelMate journey steps in chronological order matching Polarsteps
export const POLARSTEPS_TRIPS: PolarstepsTrip[] = [
  {
    id: 1,
    name: 'Kedarnath',
    lat: 30.7352,
    lng: 79.0669,
    country: 'India',
    date: 'Step 1',
    kmFromPrev: 0,
    coverImage: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?w=600&q=80',
  },
  {
    id: 2,
    name: 'Pune (Home)',
    lat: 18.5204,
    lng: 73.8567,
    country: 'India',
    date: 'Step 2',
    kmFromPrev: 1780,
    coverImage: 'https://images.unsplash.com/photo-1570168007204-dfb528c6958f?w=600&q=80',
  },
  {
    id: 3,
    name: 'Iceland',
    lat: 64.9631,
    lng: -19.0208,
    country: 'Iceland',
    date: 'Step 3',
    kmFromPrev: 6850,
    coverImage: 'https://images.unsplash.com/photo-1504893524553-b855bce32c67?w=600&q=80',
  },
  {
    id: 4,
    name: 'France',
    lat: 46.2276,
    lng: 2.2137,
    country: 'France',
    date: 'Step 4',
    kmFromPrev: 2200,
    coverImage: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?w=600&q=80',
  },
  {
    id: 5,
    name: 'Dubai',
    lat: 25.2048,
    lng: 55.2708,
    country: 'UAE',
    date: 'Step 5',
    kmFromPrev: 4600,
    coverImage: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?w=600&q=80',
  },
  {
    id: 6,
    name: 'Thailand',
    lat: 13.7563,
    lng: 100.5018,
    country: 'Thailand',
    date: 'Step 6',
    kmFromPrev: 4800,
    coverImage: 'https://images.unsplash.com/photo-1552465011-b4e21bf6e79a?w=600&q=80',
  },
  {
    id: 7,
    name: 'Bali',
    lat: -8.4095,
    lng: 115.1889,
    country: 'Indonesia',
    date: 'Step 7',
    kmFromPrev: 3000,
    coverImage: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?w=600&q=80',
  },
  {
    id: 8,
    name: 'Australia',
    lat: -25.2744,
    lng: 133.7751,
    country: 'Australia',
    date: 'Step 8',
    kmFromPrev: 4500,
    coverImage: 'https://images.unsplash.com/photo-1506973035872-a4ec16b8e8d9?w=600&q=80',
  },
];

export interface PolarstepsMapProps {
  places?: GlobePlace[];
  trips?: PolarstepsTrip[];
  onPlaceClick?: (place: GlobePlace) => void;
  className?: string;
}

export default function PolarstepsMap({
  places,
  trips = POLARSTEPS_TRIPS,
  onPlaceClick,
  className = '',
}: PolarstepsMapProps) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [selectedTrip, setSelectedTrip] = useState<PolarstepsTrip | null>(null);

  // Total travel distance calculation
  const totalKm = trips.reduce((acc, t) => acc + (t.kmFromPrev || 0), 0);

  const resetView = useCallback(() => {
    mapRef.current?.flyTo({
      center: [78, 22],
      zoom: 1.5,
      pitch: 15,
      bearing: 0,
      duration: 1200,
    });
  }, []);

  const flyToTrip = useCallback(
    (trip: PolarstepsTrip) => {
      setSelectedTrip(trip);
      mapRef.current?.flyTo({
        center: [trip.lng, trip.lat],
        zoom: 5.5,
        pitch: 30,
        bearing: 0,
        duration: 1100,
      });

      // Also trigger parent modal callback
      if (onPlaceClick) {
        onPlaceClick({
          lat: trip.lat,
          lng: trip.lng,
          name: trip.name,
          type: 'visited',
          status: 'visited',
          country: trip.country,
          tripId: `trip-${trip.id}`,
          coverImage: trip.coverImage,
        });
      }
    },
    [onPlaceClick]
  );

  useEffect(() => {
    if (!mapContainer.current || mapRef.current) return;

    ensureMapLibreWorker();
    // OPENFREEMAP - FREE, NO API KEY, NO CARTO ERROR, NO MAPBOX TOKEN
    const map = new maplibregl.Map({
      container: mapContainer.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [78, 22],
      zoom: 1.3,
      pitch: 15,
      bearing: 0,
      projection: { type: 'globe' },
      attributionControl: false,
    } as any);
    mapRef.current = map;

    map.on('load', () => {
      // 1. POLARSTEPS CONNECTED TRAVEL ROUTE
      const coordinates = trips.map((t) => [t.lng, t.lat]);

      if (coordinates.length >= 2) {
        map.addSource('polarsteps-journey-route', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates,
            },
          },
        });

        // Glowing outer route shadow
        map.addLayer({
          id: 'polarsteps-route-glow',
          type: 'line',
          source: 'polarsteps-journey-route',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': '#00C6FF',
            'line-width': 8,
            'line-opacity': 0.35,
            'line-blur': 4,
          },
        });

        // Sharp vibrant travel path line
        map.addLayer({
          id: 'polarsteps-route-line',
          type: 'line',
          source: 'polarsteps-journey-route',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': '#00F0FF',
            'line-width': 3.5,
            'line-opacity': 0.95,
          },
        });
      }

      setMapLoaded(true);
    });

    const ro = new ResizeObserver(() => map.resize());
    if (mapContainer.current) ro.observe(mapContainer.current);

    return () => {
      ro.disconnect();
      markersRef.current.forEach((m) => m.remove());
      map.remove();
      mapRef.current = null;
    };
  }, [trips]);

  // Update HTML markers whenever trips or selectedTrip change
  useEffect(() => {
    if (!mapRef.current || !mapLoaded) return;
    const map = mapRef.current;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    trips.forEach((trip) => {
      const isSelected = selectedTrip?.id === trip.id;

      const el = document.createElement('div');
      el.className = 'polarsteps-step-marker';
      el.style.display = 'flex';
      el.style.flexDirection = 'column';
      el.style.alignItems = 'center';
      el.style.cursor = 'pointer';
      el.style.transform = isSelected ? 'scale(1.18)' : 'scale(1)';
      el.style.transition = 'transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)';
      el.style.userSelect = 'none';

      // Circular Photo Avatar with Polarsteps Glowing Gradient Ring
      const avatarRing = document.createElement('div');
      avatarRing.style.position = 'relative';
      avatarRing.style.width = '48px';
      avatarRing.style.height = '48px';
      avatarRing.style.borderRadius = '50%';
      avatarRing.style.padding = '3px';
      avatarRing.style.background =
        trip.name.includes('(Home)')
          ? 'linear-gradient(135deg, #00FF88 0%, #00C6FF 60%, #0072FF 100%)'
          : 'linear-gradient(135deg, #00F0FF 0%, #0072FF 50%, #00FF88 100%)';
      avatarRing.style.boxShadow = isSelected
        ? '0 0 24px rgba(0, 198, 255, 0.95), 0 8px 24px rgba(0,0,0,0.85)'
        : '0 0 16px rgba(0, 198, 255, 0.65), 0 6px 18px rgba(0,0,0,0.85)';
      avatarRing.style.display = 'flex';
      avatarRing.style.alignItems = 'center';
      avatarRing.style.justifyContent = 'center';

      // Inner image
      const innerFrame = document.createElement('div');
      innerFrame.style.width = '100%';
      innerFrame.style.height = '100%';
      innerFrame.style.borderRadius = '50%';
      innerFrame.style.overflow = 'hidden';
      innerFrame.style.position = 'relative';
      innerFrame.style.backgroundColor = '#0A0E1A';
      innerFrame.style.border = '2px solid #05070F';

      const img = document.createElement('img');
      img.src =
        trip.coverImage ||
        'https://images.unsplash.com/photo-1586016413663-8a25a08b3d5f?w=200';
      img.alt = trip.name;
      img.style.width = '100%';
      img.style.height = '100%';
      img.style.objectFit = 'cover';
      innerFrame.appendChild(img);

      // Step Number Badge (e.g., "1", "2", "3")
      const stepBadge = document.createElement('div');
      stepBadge.style.position = 'absolute';
      stepBadge.style.top = '-2px';
      stepBadge.style.right = '-2px';
      stepBadge.style.width = '18px';
      stepBadge.style.height = '18px';
      stepBadge.style.borderRadius = '50%';
      stepBadge.style.backgroundColor = '#00C6FF';
      stepBadge.style.color = '#05070F';
      stepBadge.style.fontSize = '10px';
      stepBadge.style.fontWeight = '800';
      stepBadge.style.display = 'flex';
      stepBadge.style.alignItems = 'center';
      stepBadge.style.justifyContent = 'center';
      stepBadge.style.boxShadow = '0 2px 6px rgba(0,0,0,0.6)';
      stepBadge.innerText = String(trip.id);
      avatarRing.appendChild(stepBadge);

      avatarRing.appendChild(innerFrame);
      el.appendChild(avatarRing);

      // Destination Name Pill
      const pill = document.createElement('div');
      pill.style.marginTop = '4px';
      pill.style.padding = '3px 8px';
      pill.style.borderRadius = '9999px';
      pill.style.backgroundColor = 'rgba(10, 14, 26, 0.92)';
      pill.style.backdropFilter = 'blur(6px)';
      pill.style.border = '1px solid rgba(255, 255, 255, 0.2)';
      pill.style.color = '#FFFFFF';
      pill.style.fontSize = '11px';
      pill.style.fontWeight = '700';
      pill.style.whiteSpace = 'nowrap';
      pill.style.boxShadow = '0 4px 12px rgba(0,0,0,0.7)';
      pill.innerText = trip.name;
      el.appendChild(pill);

      el.onclick = (e) => {
        e.stopPropagation();
        flyToTrip(trip);
      };

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([trip.lng, trip.lat])
        .addTo(map);

      markersRef.current.push(marker);
    });
  }, [trips, mapLoaded, selectedTrip, flyToTrip]);

  return (
    <div className={`relative w-full h-full bg-[#05070F] overflow-hidden select-none ${className}`}>
      {/* MapLibre 3D Globe Container */}
      <div ref={mapContainer} className="absolute inset-0 w-full h-full" />

      {/* Loading state */}
      {!mapLoaded && (
        <div className="absolute inset-0 flex items-center justify-center text-white/70 text-sm gap-2.5 bg-[#05070F] z-10">
          <div className="w-5 h-5 border-2 border-[#00C6FF] border-t-transparent rounded-full animate-spin"></div>
          Loading Polarsteps globe…
        </div>
      )}

      {/* Polarsteps Stats Header / Journey Summary */}
      <div className="absolute top-4 left-4 z-20 pointer-events-none">
        <div className="bg-[#0A0E1A]/90 backdrop-blur-md border border-white/10 rounded-2xl px-4 py-2.5 shadow-2xl flex items-center gap-4 text-white">
          <div className="flex flex-col">
            <span className="text-[10px] uppercase tracking-wider text-[#00C6FF] font-bold">Steps</span>
            <span className="text-[15px] font-extrabold">{trips.length} Destinations</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div className="flex flex-col">
            <span className="text-[10px] uppercase tracking-wider text-gray-400 font-bold">Distance</span>
            <span className="text-[15px] font-extrabold">{totalKm.toLocaleString()} km</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div className="flex flex-col">
            <span className="text-[10px] uppercase tracking-wider text-emerald-400 font-bold">Status</span>
            <span className="text-[15px] font-extrabold">Active Trip</span>
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="absolute right-4 bottom-28 z-20 flex flex-col gap-2">
        <button
          onClick={() => mapRef.current?.zoomIn()}
          aria-label="Zoom in"
          className="w-10 h-10 rounded-full bg-[#0A0E1A]/90 text-white backdrop-blur border border-white/10 hover:bg-[#141C2E] active:scale-95 transition-all flex items-center justify-center font-bold text-lg shadow-xl"
        >
          +
        </button>
        <button
          onClick={() => mapRef.current?.zoomOut()}
          aria-label="Zoom out"
          className="w-10 h-10 rounded-full bg-[#0A0E1A]/90 text-white backdrop-blur border border-white/10 hover:bg-[#141C2E] active:scale-95 transition-all flex items-center justify-center font-bold text-lg shadow-xl"
        >
          −
        </button>
        <button
          onClick={resetView}
          aria-label="Reset overview"
          className="w-10 h-10 rounded-full bg-[#0A0E1A]/90 text-white backdrop-blur border border-white/10 hover:bg-[#141C2E] active:scale-95 transition-all flex items-center justify-center text-sm shadow-xl"
        >
          🎯
        </button>
      </div>

      {/* Bottom Step Carousel / Journey Timeline */}
      <div className="absolute left-0 right-0 bottom-4 z-20 px-4 overflow-x-auto scrollbar-none flex gap-2.5 pointer-events-auto">
        {trips.map((trip) => {
          const isSelected = selectedTrip?.id === trip.id;
          return (
            <button
              key={trip.id}
              onClick={() => flyToTrip(trip)}
              className={`shrink-0 flex items-center gap-2.5 px-3 py-2 rounded-2xl backdrop-blur-md border transition-all text-left shadow-lg ${
                isSelected
                  ? 'bg-gradient-to-r from-[#00C6FF]/20 to-[#0072FF]/20 border-[#00C6FF] text-white shadow-[#00C6FF]/20'
                  : 'bg-[#0A0E1A]/90 border-white/10 text-gray-300 hover:text-white hover:border-white/20'
              }`}
            >
              <div className="w-8 h-8 rounded-full overflow-hidden border border-white/20 shrink-0">
                <img
                  src={
                    trip.coverImage ||
                    'https://images.unsplash.com/photo-1586016413663-8a25a08b3d5f?w=200'
                  }
                  alt={trip.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-[#00C6FF] font-bold">Step {trip.id}</span>
                  <span className="text-[10px] text-gray-400">· {trip.country}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] font-bold text-white max-w-[100px] truncate">{trip.name}</span>
                  {trip.kmFromPrev > 0 && (
                    <span className="text-[10px] text-gray-400">+{trip.kmFromPrev.toLocaleString()} km</span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
