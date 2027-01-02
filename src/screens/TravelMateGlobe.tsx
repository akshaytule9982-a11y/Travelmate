import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as maplibregl from 'maplibre-gl';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Calendar,
  Compass,
  ExternalLink,
  RotateCcw,
  Route,
  Wallet,
  X,
} from 'lucide-react';
import landGeoJson from '../data/ne_110m_land.json';
import oceanGeoJson from '../data/ne_110m_ocean.json';
import { auth } from '../lib/firebase';
import { useAuth } from '../hooks/useAuth';
import {
  clearRecentGlobeHighlightTrip,
  getRecentGlobeHighlightTrip,
  loadUnifiedUserCompletedTrips,
  updateTripInStorage,
} from '../lib/tripStorage';
import { DESTINATION_COVERS, resolveTripCoverImage } from '../lib/destinationCovers';
import { geocodePlaceCoords, getAccurateTripDistanceKm, lookupPlaceCoords } from '../lib/geoDistance';
import { resolveTripBudgetInr } from '../lib/tripBudget';
import { getCountryInfo, inferCountryFromTrip } from '../lib/countries';
import { findTripRegistryMeta } from '../data/tripRegistry';
import TripDetailScreen from '../components/TripDetailScreen';
import { createCountryFlagElement } from '../lib/countryFlags';
import CountryFlag from '../components/CountryFlag';

export type JourneyNode = {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  flag: string;
  lat: number;
  lng: number;
  thumb: string;
  trip?: any;
};

export const JOURNEY_NODES: JourneyNode[] = [];

function isValidCoord(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    Math.abs(nLat) <= 90 &&
    Math.abs(nLng) <= 180 &&
    (Math.abs(nLat) > 0.01 || Math.abs(nLng) > 0.01)
  );
}

function cleanHighlightLabel(trip: any): string {
  const originLower = String(trip?.origin || trip?.fromCity || '')
    .toLowerCase()
    .split(',')[0]
    .trim();

  if (Array.isArray(trip?.destinations) && trip.destinations.length > 0) {
    const picked = trip.destinations
      .map((d: any) => String(d || '').trim())
      .find((d: string) => d && (!originLower || d.toLowerCase() !== originLower));
    if (picked) {
      return picked.split('•')[0].split(',')[0].trim() || 'Journey';
    }
  }

  let raw = String(trip?.destination || trip?.name || trip?.title || '').trim();
  if (!raw) return '';
  raw = raw
    .split('•')[0]
    .replace(/\s+(?:and\s+back|round\s*trip|return)\b.*$/i, '')
    .trim();

  if (raw.includes('→') || raw.includes('->') || /\s+to\s+/i.test(raw)) {
    const parts = raw
      .split(/→|->|\s+to\s+/i)
      .map((s) => s.trim())
      .filter((s) => s && !/^(?:back|home|return)$/i.test(s));
    const nonOrigin = originLower
      ? parts.filter((p) => p.toLowerCase().split(',')[0].trim() !== originLower)
      : parts;
    raw = (nonOrigin[nonOrigin.length - 1] || parts[parts.length - 1] || raw).trim();
  }

  raw = raw.split(',')[0].trim();
  return raw || 'Journey';
}

function sanitizeImageUrl(url: string): string {
  const trimmed = String(url || '').trim();
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/')
  ) {
    return trimmed;
  }
  return DESTINATION_COVERS.defaultMountain;
}

function resolveCompletedTripCoords(trip: any, destLabel: string): { lat: number; lng: number } | null {
  // 1. Explicit coordinates on trip
  if (isValidCoord(trip?.coordinates?.lat, trip?.coordinates?.lng)) {
    return { lat: Number(trip.coordinates.lat), lng: Number(trip.coordinates.lng) };
  }
  if (isValidCoord(trip?.lat, trip?.lng)) {
    return { lat: Number(trip.lat), lng: Number(trip.lng) };
  }

  // 2. Exact built-in registry metadata by ID
  const idMeta = trip?.id ? findTripRegistryMeta(String(trip.id)) : null;
  if (idMeta && isValidCoord(idMeta.coordinates?.lat, idMeta.coordinates?.lng)) {
    return { lat: idMeta.coordinates.lat, lng: idMeta.coordinates.lng };
  }

  // 3. Collect valid stops from trip.stops / trip.days / trip.itinerary (preferring destination stop over origin)
  const rawStops: any[] = [];
  if (Array.isArray(trip?.stops)) rawStops.push(...trip.stops);
  if (Array.isArray(trip?.days)) {
    trip.days.forEach((d: any) => {
      if (Array.isArray(d?.stops)) rawStops.push(...d.stops);
    });
  }
  if (Array.isArray(trip?.itinerary)) {
    trip.itinerary.forEach((d: any) => {
      if (Array.isArray(d?.stops)) rawStops.push(...d.stops);
    });
  }

  const validStops = rawStops.filter((s) => isValidCoord(s?.lat, s?.lng));
  const originLower = String(trip?.origin || trip?.fromCity || '').toLowerCase().trim();
  const destLower = destLabel.toLowerCase();

  if (validStops.length > 0) {
    const exactStop = validStops.find((s) => {
      const sName = String(s?.name || '').toLowerCase().trim();
      return sName && (!originLower || sName !== originLower) && (sName.includes(destLower) || destLower.includes(sName));
    });
    if (exactStop) {
      return { lat: Number(exactStop.lat), lng: Number(exactStop.lng) };
    }

    const nonOriginStops = originLower
      ? validStops.filter((s) => {
          const sName = String(s?.name || '').toLowerCase().trim();
          return sName && sName !== originLower && !originLower.includes(sName);
        })
      : validStops;

    if (nonOriginStops.length > 0) {
      const picked = nonOriginStops[nonOriginStops.length - 1];
      return { lat: Number(picked.lat), lng: Number(picked.lng) };
    }
  }

  // 4. Lookup known places from cleaned destination, comma-separated segments, state/region, or country
  const candidates: string[] = [destLabel];
  if (Array.isArray(trip?.destinations)) {
    trip.destinations.forEach((d: any) => {
      const cleanD = String(d || '').trim();
      if (cleanD) candidates.push(cleanD);
    });
  }
  const fullDest = String(trip?.destination || '').trim();
  if (fullDest) {
    fullDest
      .split(/,|→|->|\s+to\s+/i)
      .map((part) => part.replace(/\s+(?:and\s+back|round\s*trip|return)\b.*$/i, '').split('•')[0].trim())
      .filter((part) => part && part.toLowerCase() !== originLower && !/^(?:back|home|return)$/i.test(part))
      .forEach((part) => candidates.push(part));
    candidates.push(fullDest);
  }
  if (trip?.name) candidates.push(String(trip.name));
  if (trip?.stateOrRegion) candidates.push(String(trip.stateOrRegion));
  if (trip?.title) candidates.push(String(trip.title));

  for (const cand of candidates) {
    const found = lookupPlaceCoords(cand);
    if (found && isValidCoord(found.lat, found.lng)) {
      return { lat: found.lat, lng: found.lng };
    }
    const meta = findTripRegistryMeta(cand);
    if (meta && isValidCoord(meta.coordinates?.lat, meta.coordinates?.lng)) {
      return { lat: meta.coordinates.lat, lng: meta.coordinates.lng };
    }
  }

  if (trip?.country) {
    const countryFound = lookupPlaceCoords(String(trip.country));
    if (countryFound && isValidCoord(countryFound.lat, countryFound.lng)) {
      return { lat: countryFound.lat, lng: countryFound.lng };
    }
  }

  return null;
}

export function getCompletedJourneyNodes(explicitUid?: string): JourneyNode[] {
  const completedTrips = loadUnifiedUserCompletedTrips(explicitUid);
  const nodes: JourneyNode[] = [];
  const seenKeys = new Set<string>();
  const coordCounts = new Map<string, number>();

  completedTrips.forEach((trip, idx) => {
    const name = cleanHighlightLabel(trip);
    if (!name) return;
    const coords = resolveCompletedTripCoords(trip, name);
    if (!coords) return;

    const coordBucket = `${coords.lat.toFixed(1)},${coords.lng.toFixed(1)}`;
    const dedupeKey = `${name.toLowerCase()}@${coordBucket}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);

    // Prevent two distinct nearby highlights (e.g. Kochi & Kerala) from stacking atop one another
    const stackIdx = coordCounts.get(coordBucket) || 0;
    coordCounts.set(coordBucket, stackIdx + 1);
    const angle = stackIdx * 2.3;
    const offsetDeg = stackIdx === 0 ? 0 : 0.14 + Math.floor(stackIdx / 4) * 0.08;
    const finalLat = Math.max(-85, Math.min(85, coords.lat + Math.sin(angle) * offsetDeg));
    const finalLng = coords.lng + Math.cos(angle) * offsetDeg;

    const inferredCountry = inferCountryFromTrip(trip);
    const countryInfo = getCountryInfo(inferredCountry);
    const country = String(trip?.country || countryInfo.name || '').trim();
    const countryCode = String(countryInfo.code || '').trim();
    const flag = String(trip?.flag || countryInfo.flag || '').trim();

    nodes.push({
      id: String(trip?.id || `completed-${idx}`),
      name,
      country,
      countryCode,
      flag,
      lat: finalLat,
      lng: finalLng,
      thumb: sanitizeImageUrl(resolveTripCoverImage(trip)),
      trip,
    });
  });

  return nodes;
}

function formatQuickDate(raw: unknown): string {
  if (!raw) return '';
  const str = String(raw).trim();
  if (!str) return '';
  const d = new Date(str);
  if (!Number.isNaN(d.getTime())) {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  return str;
}

function buildQuickReviewData(node: JourneyNode) {
  const trip = node.trip || {};
  const title = String(trip?.title || trip?.destination || node.name).trim();
  const destination = String(trip?.destination || node.name).trim();
  const inferredCountry = inferCountryFromTrip(trip);
  const countryInfo = getCountryInfo(inferredCountry);
  const country = String(trip?.country || countryInfo.name || node.country || '').trim();
  const countryCode = String(node.countryCode || countryInfo.code || '').trim();
  const flag = String(trip?.flag || countryInfo.flag || node.flag || '').trim();

  const rawDays: any[] =
    Array.isArray(trip?.itinerary) && trip.itinerary.length > 0
      ? trip.itinerary
      : Array.isArray(trip?.days)
        ? trip.days
        : [];

  const durationNumFromString =
    typeof trip?.duration === 'string'
      ? parseInt(trip.duration.match(/(\d+)/)?.[1] || '0', 10)
      : 0;

  const daysCount =
    typeof trip?.daysCount === 'number' && trip.daysCount > 0
      ? trip.daysCount
      : typeof trip?.duration_days === 'number' && trip.duration_days > 0
        ? trip.duration_days
        : typeof trip?.days === 'number' && trip.days > 0
          ? trip.days
          : rawDays.length > 0
            ? rawDays.length
            : durationNumFromString > 0
              ? durationNumFromString
              : 1;

  const distanceKm = getAccurateTripDistanceKm(trip);
  const budgetCost = resolveTripBudgetInr(trip);

  const routeText =
    String(trip?.routeSummary || trip?.route || '').trim() ||
    (trip?.origin && destination && String(trip.origin).toLowerCase() !== destination.toLowerCase()
      ? `${trip.origin} → ${destination}`
      : destination);

  const mode = String(trip?.mode || '').trim();

  const startFormatted = formatQuickDate(trip?.startDate);
  const endFormatted = formatQuickDate(trip?.endDate);
  const completedFormatted = formatQuickDate(trip?.completedAt || trip?.savedAt);
  const dateLabel =
    startFormatted && endFormatted
      ? `${startFormatted} – ${endFormatted}`
      : completedFormatted
        ? `Completed ${completedFormatted}`
        : startFormatted || '';

  const highlights: string[] = [];
  if (rawDays.length > 0) {
    for (const d of rawDays.slice(0, 3)) {
      const dayNum =
        typeof d?.day === 'number'
          ? d.day
          : typeof d?.dayNumber === 'number'
            ? d.dayNumber
            : highlights.length + 1;
      const dayTitle = String(d?.title || '')
        .replace(/^day\s*\d+\s*[:\-–—]?\s*/i, '')
        .trim();
      const firstAct = Array.isArray(d?.activities)
        ? String(d.activities[0]?.title || d.activities[0] || '').trim()
        : Array.isArray(d?.main)
          ? String(d.main[0] || '').trim()
          : Array.isArray(d?.places)
            ? String(d.places[0] || '').trim()
            : '';
      const line = dayTitle || firstAct || String(d?.route || d?.summary || '').trim();
      if (line) {
        highlights.push(`Day ${dayNum} · ${line}`);
      }
    }
  }

  if (highlights.length === 0 && Array.isArray(trip?.stops) && trip.stops.length > 0) {
    trip.stops.slice(0, 3).forEach((s: any) => {
      const stopName = String(s?.name || '').trim();
      if (stopName) highlights.push(stopName);
    });
  }

  if (highlights.length === 0 && Array.isArray(trip?.highlights) && trip.highlights.length > 0) {
    trip.highlights.slice(0, 3).forEach((h: any) => {
      const text = String(h || '').trim();
      if (text) highlights.push(text);
    });
  }

  if (highlights.length === 0 && typeof trip?.rawText === 'string' && trip.rawText.trim()) {
    const dayHeadings = Array.from(
      String(trip.rawText).matchAll(/(?:^|\n)\s*(?:#{1,4}\s*|\*{1,2})?(Day\s*\d+[^\n*#]{2,70})/gi)
    );
    dayHeadings.slice(0, 3).forEach((m) => {
      const cleaned = String(m[1] || '').replace(/\*+/g, '').trim();
      if (cleaned) highlights.push(cleaned);
    });
  }

  const description = String(trip?.description || '').trim();

  return {
    title,
    destination,
    country,
    countryCode,
    flag,
    daysCount,
    distanceKm,
    budgetCost,
    routeText,
    mode,
    dateLabel,
    highlights,
    description,
    totalDaysPlanned: rawDays.length || daysCount,
  };
}

export type GlobeLabel = {
  id: string;
  name: string;
  lng: number;
  lat: number;
  type: 'continent' | 'ocean' | 'country' | 'area';
  countryCode?: string;
  flag?: string;
  priority: number; // 1 = highest, 5 = lowest
};

export const MAJOR_GLOBE_NAMES: GlobeLabel[] = [
  // Continents (Priority 1 - Global Scale, offset cleanly from country centers)
  { id: 'c-na', name: 'NORTH AMERICA', lng: -108.0, lat: 51.0, type: 'continent', priority: 1 },
  { id: 'c-sa', name: 'SOUTH AMERICA', lng: -62.0, lat: -23.0, type: 'continent', priority: 1 },
  { id: 'c-eu', name: 'EUROPE', lng: 18.0, lat: 57.5, type: 'continent', priority: 1 },
  { id: 'c-af', name: 'AFRICA', lng: 18.0, lat: 6.0, type: 'continent', priority: 1 },
  { id: 'c-as', name: 'ASIA', lng: 86.0, lat: 47.0, type: 'continent', priority: 1 },
  { id: 'c-au', name: 'AUSTRALIA', lng: 135.0, lat: -32.0, type: 'continent', priority: 1 },
  { id: 'c-an', name: 'ANTARCTICA', lng: 0.0, lat: -80.0, type: 'continent', priority: 1 },

  // Oceans & Seas (Priority 2 - Oceanic Expanses)
  { id: 'o-pac', name: 'PACIFIC OCEAN', lng: -160.0, lat: 4.0, type: 'ocean', priority: 2 },
  { id: 'o-spac', name: 'SOUTH PACIFIC', lng: -125.0, lat: -26.0, type: 'ocean', priority: 2 },
  { id: 'o-atl', name: 'ATLANTIC OCEAN', lng: -35.0, lat: 22.0, type: 'ocean', priority: 2 },
  { id: 'o-satl', name: 'SOUTH ATLANTIC', lng: -18.0, lat: -24.0, type: 'ocean', priority: 2 },
  { id: 'o-ind', name: 'INDIAN OCEAN', lng: 80.0, lat: -16.0, type: 'ocean', priority: 2 },
  { id: 'o-arc', name: 'ARCTIC OCEAN', lng: 0.0, lat: 82.0, type: 'ocean', priority: 2 },
  { id: 'o-sth', name: 'SOUTHERN OCEAN', lng: 20.0, lat: -62.0, type: 'ocean', priority: 2 },
  { id: 'o-med', name: 'MEDITERRANEAN SEA', lng: 18.0, lat: 35.0, type: 'ocean', priority: 2 },

  // Tier 1 Major Countries (Priority 3)
  { id: 'cnt-us', name: 'United States', countryCode: 'US', flag: '🇺🇸', lng: -97.5, lat: 38.0, type: 'country', priority: 3 },
  { id: 'cnt-ca', name: 'Canada', countryCode: 'CA', flag: '🇨🇦', lng: -106.0, lat: 62.5, type: 'country', priority: 3 },
  { id: 'cnt-br', name: 'Brazil', countryCode: 'BR', flag: '🇧🇷', lng: -50.5, lat: -10.5, type: 'country', priority: 3 },
  { id: 'cnt-in', name: 'India', countryCode: 'IN', flag: '🇮🇳', lng: 78.5, lat: 20.5, type: 'country', priority: 3 },
  { id: 'cnt-cn', name: 'China', countryCode: 'CN', flag: '🇨🇳', lng: 106.0, lat: 34.5, type: 'country', priority: 3 },
  { id: 'cnt-jp', name: 'Japan', countryCode: 'JP', flag: '🇯🇵', lng: 138.0, lat: 36.5, type: 'country', priority: 3 },
  { id: 'cnt-ru', name: 'Russia', countryCode: 'RU', flag: '🇷🇺', lng: 95.0, lat: 62.5, type: 'country', priority: 3 },
  { id: 'cnt-au', name: 'Australia', countryCode: 'AU', flag: '🇦🇺', lng: 133.5, lat: -21.5, type: 'country', priority: 3 },
  { id: 'cnt-gb', name: 'United Kingdom', countryCode: 'GB', flag: '🇬🇧', lng: -2.2, lat: 54.0, type: 'country', priority: 3 },
  { id: 'cnt-fr', name: 'France', countryCode: 'FR', flag: '🇫🇷', lng: 2.2, lat: 46.2, type: 'country', priority: 3 },
  { id: 'cnt-de', name: 'Germany', countryCode: 'DE', flag: '🇩🇪', lng: 10.4, lat: 50.8, type: 'country', priority: 3 },
  { id: 'cnt-eg', name: 'Egypt', countryCode: 'EG', flag: '🇪🇬', lng: 30.5, lat: 27.0, type: 'country', priority: 3 },
  { id: 'cnt-za', name: 'South Africa', countryCode: 'ZA', flag: '🇿🇦', lng: 24.5, lat: -29.0, type: 'country', priority: 3 },
  { id: 'cnt-sa', name: 'Saudi Arabia', countryCode: 'SA', flag: '🇸🇦', lng: 44.5, lat: 23.5, type: 'country', priority: 3 },

  // Tier 2 Prominent Countries (Priority 4)
  { id: 'cnt-mx', name: 'Mexico', countryCode: 'MX', flag: '🇲🇽', lng: -102.0, lat: 23.5, type: 'country', priority: 4 },
  { id: 'cnt-ar', name: 'Argentina', countryCode: 'AR', flag: '🇦🇷', lng: -64.5, lat: -36.5, type: 'country', priority: 4 },
  { id: 'cnt-co', name: 'Colombia', countryCode: 'CO', flag: '🇨🇴', lng: -73.0, lat: 4.5, type: 'country', priority: 4 },
  { id: 'cnt-pe', name: 'Peru', countryCode: 'PE', flag: '🇵🇪', lng: -75.0, lat: -9.5, type: 'country', priority: 4 },
  { id: 'cnt-cl', name: 'Chile', countryCode: 'CL', flag: '🇨🇱', lng: -71.5, lat: -32.5, type: 'country', priority: 4 },
  { id: 'cnt-it', name: 'Italy', countryCode: 'IT', flag: '🇮🇹', lng: 12.8, lat: 42.2, type: 'country', priority: 4 },
  { id: 'cnt-es', name: 'Spain', countryCode: 'ES', flag: '🇪🇸', lng: -3.7, lat: 40.4, type: 'country', priority: 4 },
  { id: 'cnt-ch', name: 'Switzerland', countryCode: 'CH', flag: '🇨🇭', lng: 8.2, lat: 46.8, type: 'country', priority: 4 },
  { id: 'cnt-no', name: 'Norway', countryCode: 'NO', flag: '🇳🇴', lng: 9.0, lat: 61.5, type: 'country', priority: 4 },
  { id: 'cnt-se', name: 'Sweden', countryCode: 'SE', flag: '🇸🇪', lng: 16.0, lat: 61.5, type: 'country', priority: 4 },
  { id: 'cnt-gr', name: 'Greece', countryCode: 'GR', flag: '🇬🇷', lng: 22.0, lat: 39.0, type: 'country', priority: 4 },
  { id: 'cnt-tr', name: 'Turkey', countryCode: 'TR', flag: '🇹🇷', lng: 35.0, lat: 39.0, type: 'country', priority: 4 },
  { id: 'cnt-ae', name: 'UAE', countryCode: 'AE', flag: '🇦🇪', lng: 54.5, lat: 24.0, type: 'country', priority: 4 },
  { id: 'cnt-kr', name: 'South Korea', countryCode: 'KR', flag: '🇰🇷', lng: 127.8, lat: 36.3, type: 'country', priority: 4 },
  { id: 'cnt-id', name: 'Indonesia', countryCode: 'ID', flag: '🇮🇩', lng: 118.0, lat: -2.0, type: 'country', priority: 4 },
  { id: 'cnt-th', name: 'Thailand', countryCode: 'TH', flag: '🇹🇭', lng: 101.0, lat: 15.0, type: 'country', priority: 4 },
  { id: 'cnt-vn', name: 'Vietnam', countryCode: 'VN', flag: '🇻🇳', lng: 106.0, lat: 16.0, type: 'country', priority: 4 },
  { id: 'cnt-ph', name: 'Philippines', countryCode: 'PH', flag: '🇵🇭', lng: 122.0, lat: 13.0, type: 'country', priority: 4 },
  { id: 'cnt-nz', name: 'New Zealand', countryCode: 'NZ', flag: '🇳🇿', lng: 172.0, lat: -41.0, type: 'country', priority: 4 },
  { id: 'cnt-is', name: 'Iceland', countryCode: 'IS', flag: '🇮🇸', lng: -19.0, lat: 64.9, type: 'country', priority: 4 },
  { id: 'cnt-ng', name: 'Nigeria', countryCode: 'NG', flag: '🇳🇬', lng: 5.5, lat: 9.5, type: 'country', priority: 4 },
  { id: 'cnt-ke', name: 'Kenya', countryCode: 'KE', flag: '🇰🇪', lng: 38.0, lat: 0.5, type: 'country', priority: 4 },
  { id: 'cnt-ma', name: 'Morocco', countryCode: 'MA', flag: '🇲🇦', lng: -7.5, lat: 32.0, type: 'country', priority: 4 },

  // Famous Area & Scenic Destination Names (Priority 5)
  { id: 'ar-sv', name: 'Silicon Valley', lng: -122.0, lat: 37.4, type: 'area', priority: 5 },
  { id: 'ar-gc', name: 'Grand Canyon', lng: -112.1, lat: 36.1, type: 'area', priority: 5 },
  { id: 'ar-riv', name: 'French Riviera', lng: 7.0, lat: 43.5, type: 'area', priority: 5 },
  { id: 'ar-tus', name: 'Tuscany Valley', lng: 11.2, lat: 43.4, type: 'area', priority: 5 },
  { id: 'ar-alp', name: 'Swiss Alps', lng: 8.2, lat: 46.8, type: 'area', priority: 5 },
  { id: 'ar-san', name: 'Santorini Caldera', lng: 25.4, lat: 36.4, type: 'area', priority: 5 },
  { id: 'ar-cap', name: 'Cappadocia', lng: 34.8, lat: 38.6, type: 'area', priority: 5 },
  { id: 'ar-him', name: 'Himalayas', lng: 85.0, lat: 28.5, type: 'area', priority: 5 },
  { id: 'ar-goa', name: 'Goa Coast', lng: 73.8, lat: 15.3, type: 'area', priority: 5 },
  { id: 'ar-bali', name: 'Bali Paradise', lng: 115.2, lat: -8.4, type: 'area', priority: 5 },
  { id: 'ar-kyo', name: 'Kyoto Heritage', lng: 135.8, lat: 35.0, type: 'area', priority: 5 },
  { id: 'ar-phu', name: 'Phuket Bay', lng: 98.3, lat: 7.9, type: 'area', priority: 5 },
  { id: 'ar-dub', name: 'Dubai Marina', lng: 55.2, lat: 25.1, type: 'area', priority: 5 },
  { id: 'ar-ser', name: 'Serengeti Plains', lng: 34.8, lat: -2.3, type: 'area', priority: 5 },
  { id: 'ar-pat', name: 'Patagonia', lng: -70.0, lat: -47.0, type: 'area', priority: 5 },
  { id: 'ar-amz', name: 'Amazon Rainforest', lng: -62.0, lat: -4.0, type: 'area', priority: 5 },
  { id: 'ar-gbr', name: 'Great Barrier Reef', lng: 148.0, lat: -18.2, type: 'area', priority: 5 },
  { id: 'ar-mil', name: 'Milford Sound', lng: 167.9, lat: -44.6, type: 'area', priority: 5 },
  { id: 'ar-sah', name: 'Sahara Oasis', lng: 11.0, lat: 23.0, type: 'area', priority: 5 },
];


// High-quality animated parallax starfield that slowly drifts behind the 3D globe in deep space
function AnimatedStarfield() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId: number;
    let width = 0;
    let height = 0;

    type Star = {
      x: number;
      y: number;
      size: number;
      baseAlpha: number;
      twinkleSpeed: number;
      twinklePhase: number;
      color: string;
      vx: number;
      vy: number;
      hasGlow: boolean;
      depth: number;
    };

    const starColors = [
      '#ffffff',
      '#f0f9ff',
      '#bae6fd',
      '#93c5fd',
      '#bfdbfe',
      '#c7d2fe',
      '#fef3c7',
      '#e0e7ff',
    ];

    let stars: Star[] = [];

    const initStars = (w: number, h: number) => {
      const count = Math.floor((w * h) / 4200);
      const numStars = Math.max(180, Math.min(count, 380));
      const arr: Star[] = [];

      for (let i = 0; i < numStars; i++) {
        // Multi-tier depth distribution
        const depthRoll = Math.random();
        let depth = 0;
        let size = 0.7;
        let speedMult = 0.04;
        let hasGlow = false;

        if (depthRoll > 0.88) {
          // Foreground bright sparkling star
          depth = 2;
          size = 1.8 + Math.random() * 0.9;
          speedMult = 0.12;
          hasGlow = Math.random() < 0.8;
        } else if (depthRoll > 0.55) {
          // Midground star
          depth = 1;
          size = 1.1 + Math.random() * 0.5;
          speedMult = 0.07;
          hasGlow = Math.random() < 0.25;
        } else {
          // Deep distant pinprick star
          depth = 0;
          size = 0.6 + Math.random() * 0.4;
          speedMult = 0.035;
        }

        // Slow majestic drift vector (gentle diagonal drift across space: upper-right)
        const vx = 0.22 * speedMult;
        const vy = -0.07 * speedMult;

        arr.push({
          x: Math.random() * w,
          y: Math.random() * h,
          size,
          baseAlpha: 0.35 + Math.random() * 0.55,
          twinkleSpeed: 0.6 + Math.random() * 2.0,
          twinklePhase: Math.random() * Math.PI * 2,
          color: starColors[Math.floor(Math.random() * starColors.length)],
          vx,
          vy,
          hasGlow,
          depth,
        });
      }
      return arr;
    };

    const handleResize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.scale(dpr, dpr);
      stars = initStars(width, height);
    };

    handleResize();
    window.addEventListener('resize', handleResize);

    let lastTime = performance.now();

    const render = (now: number) => {
      const delta = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];

        // Slowly drift stars
        s.x += s.vx * delta * 60;
        s.y += s.vy * delta * 60;

        // Seamless wrap-around
        if (s.x > width + 10) s.x = -10;
        if (s.x < -10) s.x = width + 10;
        if (s.y > height + 10) s.y = -10;
        if (s.y < -10) s.y = height + 10;

        // Twinkle calculation
        const twinkle = Math.sin(now * 0.001 * s.twinkleSpeed + s.twinklePhase);
        const alpha = Math.max(0.12, Math.min(1.0, s.baseAlpha + twinkle * 0.28));

        ctx.save();
        ctx.globalAlpha = alpha;

        if (s.hasGlow) {
          // Soft atmospheric/optical diffraction glow for prominent stars
          const grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.size * 3.5);
          grad.addColorStop(0, s.color);
          grad.addColorStop(0.35, s.color);
          grad.addColorStop(1, 'transparent');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.size * 3.5, 0, Math.PI * 2);
          ctx.fill();
        }

        // Star core
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none z-0"
      style={{ opacity: 0.92 }}
    />
  );
}

export default function TravelMateGlobe({ className }: { className?: string } = {}) {
  const { user } = useAuth();
  const activeUid = user?.uid || user?.id || auth.currentUser?.uid || 'guest';

  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const haloRef = useRef<HTMLDivElement>(null);
  const haloBackRef = useRef<HTMLDivElement>(null);
  const userInteractingRef = useRef(false);
  const isFlyingInRef = useRef(false);
  const journeyMarkersRef = useRef<maplibregl.Marker[]>([]);
  const journeyPinElsRef = useRef<Array<{ id: string; el: HTMLElement }>>([]);
  const prevNodeIdsRef = useRef<Set<string> | null>(null);
  const flownTargetIdRef = useRef<string | null>(null);
  const showcaseTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedHighlight, setSelectedHighlight] = useState<JourneyNode | null>(null);
  const [freshHighlightNode, setFreshHighlightNode] = useState<JourneyNode | null>(null);
  const [fullDetailTrip, setFullDetailTrip] = useState<any | null>(null);

  const quickReview = useMemo(
    () => (selectedHighlight ? buildQuickReviewData(selectedHighlight) : null),
    [selectedHighlight]
  );

  useEffect(() => {
    journeyPinElsRef.current.forEach(({ id, el }) => {
      if (selectedHighlight && selectedHighlight.id === id) {
        el.classList.add('is-selected');
      } else {
        el.classList.remove('is-selected');
      }
    });
  }, [selectedHighlight]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !fullDetailTrip) {
        setSelectedHighlight(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullDetailTrip]);

  useEffect(() => {
    if (!mapContainer.current) return;

    // Configure worker URL if available
    try {
      (maplibregl as any).setWorkerUrl?.('/maplibre-gl-worker.js');
    } catch {
      // ignore
    }

    // Initialize MapLibre GL in 3D Globe Projection
    const map = new maplibregl.Map({
      container: mapContainer.current,
      style: {
        version: 8,
        glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
        sources: {
          // Natural Earth Vector Boundaries: Land & Ocean
          'ne-land': {
            type: 'geojson',
            data: landGeoJson as any,
            maxzoom: 6,
          },
          'ne-ocean': {
            type: 'geojson',
            data: oceanGeoJson as any,
            maxzoom: 6,
          },

          // 1. High-resolution global satellite photography (Esri World Imagery)
          'satellite-tiles': {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            ],
            tileSize: 256,
            maxzoom: 19,
            attribution: 'Esri, Maxar, Earthstar Geographics',
          },
          // 2. Road and highway network (Esri World Transportation)
          'transportation-tiles': {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
            ],
            tileSize: 256,
            maxzoom: 19,
          },
          // 3. Place names, administrative borders, and street names
          'boundaries-places-tiles': {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
            ],
            tileSize: 256,
            maxzoom: 19,
          },
        },
        layers: [
          // 0. Base water background: Deep royal sapphire ocean abyss matching reference image
          {
            id: 'background',
            type: 'background',
            paint: {
              'background-color': '#0d2854',
            },
          },
          // 1. High-contrast, highly saturated photorealistic satellite imagery (exact colors from mockup)
          {
            id: 'satellite-layer',
            type: 'raster',
            source: 'satellite-tiles',
            minzoom: 0,
            maxzoom: 22,
            paint: {
              // Boost saturation and contrast to bring out the emerald greens, golden Sahara/Arabian sands, and deep blue water
              'raster-saturation': 0.65,
              'raster-contrast': 0.28,
              'raster-brightness-min': 0.0,
              'raster-brightness-max': 0.98,
            },
          },
          // 2. Deep Royal/Sapphire Blue Ocean Overlay (exact color from image: #1d4ed8 / #1e40af)
          {
            id: 'ocean-tint-layer',
            type: 'fill',
            source: 'ne-ocean',
            paint: {
              'fill-color': '#1d4ed8',
              'fill-opacity': [
                'interpolate',
                ['linear'],
                ['zoom'],
                1, 0.36,
                3, 0.28,
                5, 0.14,
                7, 0.0,
              ],
            },
          },
          // 3. Tropical Cyan/Turquoise Coastal Shelf Glow (exact electric coastal rim seen in mockup)
          {
            id: 'coastal-glow-layer',
            type: 'line',
            source: 'ne-land',
            paint: {
              'line-color': '#38bdf8',
              'line-width': 3.2,
              'line-blur': 4.0,
              'line-opacity': [
                'interpolate',
                ['linear'],
                ['zoom'],
                1, 0.78,
                3, 0.62,
                5, 0.32,
                7, 0.0,
              ],
            },
          },
          // 4. Inner Cyan Coastal Fringe for sparkling shoreline detail
          {
            id: 'coastal-rim-layer',
            type: 'line',
            source: 'ne-land',
            paint: {
              'line-color': '#22d3ee',
              'line-width': 1.2,
              'line-blur': 0.8,
              'line-opacity': [
                'interpolate',
                ['linear'],
                ['zoom'],
                1, 0.85,
                3, 0.70,
                5, 0.35,
                7, 0.0,
              ],
            },
          },
          // 5. Rich Emerald Forest/Vegetation Overlay (exact rich viridian green: #15803d)
          {
            id: 'land-tint-layer',
            type: 'fill',
            source: 'ne-land',
            paint: {
              'fill-color': '#15803d',
              'fill-opacity': [
                'interpolate',
                ['linear'],
                ['zoom'],
                1, 0.24,
                3, 0.18,
                5, 0.08,
                7, 0.0,
              ],
            },
          },

          // 7. Overlaid roads and transportation (rises smoothly when zooming into ground level)
          {
            id: 'transportation-layer',
            type: 'raster',
            source: 'transportation-tiles',
            minzoom: 6,
            maxzoom: 22,
            paint: {
              'raster-opacity': 0.88,
              'raster-contrast': 0.15,
            },
          },
          // 8. Overlaid place and road names: rises to full visibility as macro globe labels blur out
          {
            id: 'boundaries-places-layer',
            type: 'raster',
            source: 'boundaries-places-tiles',
            minzoom: 4,
            maxzoom: 22,
            paint: {
              'raster-opacity': [
                'interpolate',
                ['linear'],
                ['zoom'],
                4, 0.25,
                6, 0.75,
                8, 0.95,
                10, 0.95,
              ],
            },
          },
        ],
      },
      center: [55, 20], // Centered gracefully showing Europe, Middle East, India, and Asia
      zoom: 1.65,
      minZoom: 1.25,
      maxZoom: 19,
      pitch: 0,
      maxPitch: 0,
      bearing: 0,
      scrollZoom: { around: 'center' },
      touchZoomRotate: { around: 'center' },
      touchPitch: false,
      dragRotate: false,
      fadeDuration: 0,
      attributionControl: false,
    });

    try {
      map.touchZoomRotate.disableRotation();
    } catch {
      // Safe catch
    }

    // Enable 3D Globe Projection
    try {
      map.setProjection({ type: 'globe' });
    } catch {
      // Safe catch
    }

    // Configure transparent sky & atmospheric limb glow (prevents dark sky curtain flash on zoom)
    try {
      (map as any).setSky?.({
        'sky-color': 'transparent',
        'horizon-color': 'rgba(56, 189, 248, 0.22)',
        'sky-horizon-blend': 0.5,
        'atmosphere-blend': [
          'interpolate',
          ['linear'],
          ['zoom'],
          0, 1.0,
          5, 0.75,
          7, 0.0,
        ],
      });
    } catch {
      // Safe catch
    }

    mapRef.current = map;

    // Prevent unhandled MapLibre AJAXError console errors when ArcGIS raster tiles
    // are aborted, throttled, or transiently fail during globe spin/zoom.
    map.on('error', (event) => {
      const err = (event as { error?: { name?: string; status?: number; message?: string }; sourceId?: string })?.error;
      const sourceId = (event as { sourceId?: string })?.sourceId;
      const message = String(err?.message || '');
      const status = typeof err?.status === 'number' ? err.status : undefined;
      const isTransientTileError =
        Boolean(sourceId) ||
        err?.name === 'AJAXError' ||
        /failed to fetch|networkerror|abort/i.test(message) ||
        status === 0 ||
        status === 404 ||
        status === 429 ||
        (typeof status === 'number' && status >= 500);
      if (isTransientTileError) {
        return;
      }
      console.warn('[TravelMateGlobe] Map warning:', message || err);
    });

    // Moderate spinning Earth rotation at globe orbit view
    let idleTimer: ReturnType<typeof setTimeout>;
    let animFrameId: number;
    let lastSpinTime = performance.now();
    let prevZoom = map.getZoom();
    let isAdjustingPitch = false;
    let aroundMode: 'center' | 'pointer' = 'center';

    // Exact 3D perspective sphere silhouette matching MapLibre's VerticalPerspectiveTransform
    const updateAtmosphereGlow = () => {
      if (!mapRef.current || !haloRef.current) return;
      const currentMap = mapRef.current;
      const zoom = currentMap.getZoom();
      const container = currentMap.getContainer();
      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      if (width <= 0 || height <= 0) return;

      const lat = Math.min(Math.abs(currentMap.getCenter().lat), 85.051129);
      const planetScale = Math.max(0.08, Math.cos((lat * Math.PI) / 180));
      const worldSize = 512 * Math.pow(2, zoom);
      const R = worldSize / (2 * Math.PI * planetScale);

      const fovDeg =
        typeof (currentMap as any).transform?.fov === 'number'
          ? (currentMap as any).transform.fov
          : 36.86989764584402;
      const halfFovRad = ((fovDeg * Math.PI) / 180) / 2;
      const D = (0.5 * height) / Math.tan(halfFovRad);
      const pitchRad = (currentMap.getPitch() * Math.PI) / 180;

      const cy = -R * Math.sin(pitchRad);
      const cz = -(D + R * Math.cos(pitchRad));
      const distSq = cy * cy + cz * cz;

      const screenX = width / 2;
      const screenY = height / 2 + D * (-cy / Math.max(1, -cz));
      const screenRadius =
        distSq > R * R
          ? (D * R) / Math.sqrt(distSq - R * R)
          : (D * R) / Math.max(1, -cz);
      const diameter = Math.round(screenRadius * 2);

      // Smooth fade out as camera approaches ground/satellite view (zoom 2.8 -> 4.8)
      let opacity = 1;
      if (zoom > 2.8) {
        opacity = Math.max(0, 1 - (zoom - 2.8) / (4.8 - 2.8));
      }

      const haloEl = haloRef.current;
      haloEl.style.width = `${diameter}px`;
      haloEl.style.height = `${diameter}px`;
      haloEl.style.left = `${screenX}px`;
      haloEl.style.top = `${screenY}px`;
      haloEl.style.opacity = opacity.toFixed(3);
      haloEl.style.visibility = opacity <= 0.005 ? 'hidden' : 'visible';

      if (haloBackRef.current) {
        const backEl = haloBackRef.current;
        const backDiameter = Math.round(diameter + Math.min(110, diameter * 0.28));
        backEl.style.width = `${backDiameter}px`;
        backEl.style.height = `${backDiameter}px`;
        backEl.style.left = `${screenX}px`;
        backEl.style.top = `${screenY}px`;
        backEl.style.opacity = (opacity * 0.95).toFixed(3);
        backEl.style.visibility = opacity <= 0.005 ? 'hidden' : 'visible';
      }
    };

    const spinGlobe = () => {
      const now = performance.now();
      const deltaSec = Math.min((now - lastSpinTime) / 1000, 0.1);
      lastSpinTime = now;

      if (
        !userInteractingRef.current &&
        !isFlyingInRef.current &&
        mapRef.current &&
        !map.isZooming() &&
        !map.isMoving() &&
        !map.isRotating()
      ) {
        const currentZoom = map.getZoom();
        if (currentZoom < 4.2) {
          const center = map.getCenter();
          // Calibrated gentle spin rate: 2.4 degrees/sec (smooth, majestic planetary drift)
          const stepLng = 2.4 * deltaSec;
          map.jumpTo({ center: [center.lng - stepLng, center.lat] });
          updateAtmosphereGlow();
        }
      }
      animFrameId = requestAnimationFrame(spinGlobe);
    };

    // Tracking list of globe labels with precomputed dimensions for zero-overlap collision detection
    type LabelItem = {
      element: HTMLElement;
      innerElement: HTMLElement;
      data: GlobeLabel;
      width: number;
      height: number;
      startZoom: number;
      endZoom: number;
      maxBlur: number;
      lastVisible?: boolean;
      lastBlur?: number;
      lastOpacity?: number;
      lastScale?: number;
    };

    const activeLabels: LabelItem[] = [];

    // Collision detection & Progressive Depth-of-Field Blur update function (optimized with style memoization)
    const updateGlobeLabels = () => {
      if (!mapRef.current) return;
      const currentMap = mapRef.current;
      const zoom = currentMap.getZoom();
      const container = currentMap.getContainer();
      const screenW = container.clientWidth || window.innerWidth;
      const screenH = container.clientHeight || window.innerHeight;

      // Accepted screen bounding boxes for this frame (prevent any overlapping!)
      const placedBoxes: Array<{ left: number; right: number; top: number; bottom: number }> = [];
      const collisionBuffer = 4; // Crisp spacing around each label while showing country flags cleanly

      for (let i = 0; i < activeLabels.length; i++) {
        const item = activeLabels[i];
        const el = item.element;
        const inner = item.innerElement;
        const { type, lng, lat } = item.data;

        // 1. Zoom range cutoff
        const isOutOfZoom = zoom >= item.endZoom || (type === 'area' && zoom < 2.8);
        const isOccluded = el.classList.contains('maplibregl-marker-covered');

        if (isOutOfZoom || isOccluded) {
          if (item.lastVisible !== false) {
            el.style.display = 'none';
            inner.style.opacity = '0';
            item.lastVisible = false;
          }
          continue;
        }

        // 3. Project 3D globe coordinates to screen (x, y)
        const pos = currentMap.project([lng, lat]);

        // Screen boundary visibility check
        if (pos.x < -80 || pos.x > screenW + 80 || pos.y < -80 || pos.y > screenH + 80) {
          if (item.lastVisible !== false) {
            el.style.display = 'none';
            inner.style.opacity = '0';
            item.lastVisible = false;
          }
          continue;
        }

        // 4. Calculate 2D Axis-Aligned Bounding Box (AABB)
        const w = item.width;
        const h = item.height;
        const box = {
          left: pos.x - w / 2 - collisionBuffer,
          right: pos.x + w / 2 + collisionBuffer,
          top: pos.y - h / 2 - collisionBuffer,
          bottom: pos.y + h / 2 + collisionBuffer,
        };

        // 5. Overlap collision test against already accepted higher-priority labels
        let collides = false;
        for (let j = 0; j < placedBoxes.length; j++) {
          const b = placedBoxes[j];
          if (box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top) {
            collides = true;
            break;
          }
        }

        // If it collides with a higher-priority label, suppress it to guarantee zero overlap!
        if (collides) {
          if (item.lastVisible !== false) {
            el.style.display = 'none';
            inner.style.opacity = '0';
            item.lastVisible = false;
          }
          continue;
        }

        // Place box as accepted
        placedBoxes.push(box);

        if (item.lastVisible !== true) {
          el.style.display = 'block';
          item.lastVisible = true;
        }

        // 6. Progressive Depth-of-Field Blur transition (quantized to prevent layout thrashing)
        let blurPx = 0;
        let opacity = 1;
        let scale = 1;

        if (type === 'area' && zoom < 3.4) {
          opacity = Math.min(1, Math.max(0, (zoom - 2.8) / (3.4 - 2.8)));
        } else if (zoom > item.startZoom) {
          const progress = (zoom - item.startZoom) / (item.endZoom - item.startZoom);
          blurPx = progress * item.maxBlur;
          opacity = Math.max(0, 1 - Math.pow(progress, 1.25));
          scale = 1 + progress * 0.15;
        }

        const roundedBlur = Math.round(blurPx);
        const roundedOpacity = Math.round(opacity * 10) / 10;
        const roundedScale = Math.round(scale * 20) / 20;

        if (item.lastBlur !== roundedBlur) {
          inner.style.filter = roundedBlur > 0 ? `blur(${roundedBlur}px)` : 'none';
          item.lastBlur = roundedBlur;
        }

        if (item.lastOpacity !== roundedOpacity) {
          inner.style.opacity = roundedOpacity.toString();
          el.style.pointerEvents = roundedOpacity < 0.2 ? 'none' : 'auto';
          item.lastOpacity = roundedOpacity;
        }

        if (item.lastScale !== roundedScale) {
          inner.style.transform = roundedScale !== 1 ? `scale(${roundedScale})` : 'none';
          item.lastScale = roundedScale;
        }
      }
    };

    // Throttle label and atmosphere updates with RequestAnimationFrame to eliminate frame drops during zoom
    let labelUpdatePending = false;
    const scheduleLabelUpdate = () => {
      updateAtmosphereGlow();
      if (labelUpdatePending) return;
      labelUpdatePending = true;
      requestAnimationFrame(() => {
        labelUpdatePending = false;
        updateGlobeLabels();
      });
    };

    map.on('load', () => {
      setLoaded(true);
      try {
        map.setProjection({ type: 'globe' });
      } catch {
        // Safe catch
      }

      // Completed journey highlights are dynamically synced in the effect below

      // Sort geographic labels by priority (1 = Continents, 2 = Oceans, 3 = Tier 1 Countries, 4 = Tier 2 Countries, 5 = Areas)
      const sortedLabelsData = [...MAJOR_GLOBE_NAMES].sort((a, b) => a.priority - b.priority);

      // Create and attach attractive labels
      sortedLabelsData.forEach((item) => {
        const el = document.createElement('div');
        el.className = 'globe-name-label';

        const inner = document.createElement('div');
        inner.className = 'globe-label-inner';

        let width = 100;
        let height = 28;
        let startZoom = 2.4;
        let endZoom = 5.4;
        let maxBlur = 14;

        if (item.type === 'continent') {
          startZoom = 1.8;
          endZoom = 3.2;
          maxBlur = 14;
          width = item.name.length * 8.5 + 24;
          height = 24;
          const labelEl = document.createElement('div');
          labelEl.style.fontSize = '13px';
          labelEl.style.fontWeight = '800';
          labelEl.style.letterSpacing = '0.35em';
          labelEl.style.color = '#ffffff';
          labelEl.style.textShadow = '0 0 16px rgba(56, 189, 248, 0.95), 0 0 4px #000, 0 2px 6px rgba(0,0,0,0.95)';
          labelEl.style.textTransform = 'uppercase';
          labelEl.style.whiteSpace = 'nowrap';
          labelEl.style.cursor = 'pointer';
          labelEl.style.padding = '3px 8px';
          labelEl.textContent = item.name;
          inner.appendChild(labelEl);
        } else if (item.type === 'ocean') {
          startZoom = 1.8;
          endZoom = 3.8;
          maxBlur = 12;
          width = item.name.length * 9.0 + 44;
          height = 26;
          const oceanEl = document.createElement('div');
          oceanEl.style.fontSize = '12px';
          oceanEl.style.fontWeight = '600';
          oceanEl.style.fontStyle = 'italic';
          oceanEl.style.letterSpacing = '0.32em';
          oceanEl.style.color = '#67e8f9';
          oceanEl.style.textShadow = '0 0 14px rgba(29, 78, 216, 0.95), 0 0 4px #000, 0 2px 5px rgba(0,0,0,0.9)';
          oceanEl.style.textTransform = 'uppercase';
          oceanEl.style.whiteSpace = 'nowrap';
          oceanEl.style.cursor = 'pointer';
          oceanEl.style.padding = '2px 6px';
          oceanEl.textContent = `~ ${item.name} ~`;
          inner.appendChild(oceanEl);
        } else if (item.type === 'country') {
          startZoom = 2.8;
          endZoom = 5.8;
          maxBlur = 14;
          width = item.name.length * 7.2 + 44;
          height = 26;
          const badge = document.createElement('div');
          badge.className = 'globe-country-badge';
          badge.appendChild(createCountryFlagElement(item.countryCode || item.name, 17, 12));
          const nameSpan = document.createElement('span');
          nameSpan.textContent = item.name;
          badge.appendChild(nameSpan);
          inner.appendChild(badge);
        } else {
          // Famous Area Name
          startZoom = 3.2;
          endZoom = 6.8;
          maxBlur = 12;
          width = item.name.length * 7.0 + 36;
          height = 24;
          const areaEl = document.createElement('div');
          areaEl.className = 'globe-area-badge';
          const starSpan = document.createElement('span');
          starSpan.style.color = '#f59e0b';
          starSpan.style.fontSize = '9px';
          starSpan.style.lineHeight = '1';
          starSpan.textContent = '✦';
          const nameSpan = document.createElement('span');
          nameSpan.textContent = item.name;
          areaEl.appendChild(starSpan);
          areaEl.appendChild(nameSpan);
          inner.appendChild(areaEl);
        }

        el.appendChild(inner);

        // Smooth camera flight when clicking any name (animates depth blur in real-time)
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          setSelectedHighlight(null);
          userInteractingRef.current = true;
          isFlyingInRef.current = true;
          const targetZoom =
            item.type === 'continent' ? 3.5 : item.type === 'ocean' ? 3.0 : item.type === 'country' ? 6.5 : 9.0;
          map.setMaxPitch(targetZoom >= 5 ? 60 : 0);
          map.flyTo({
            center: [item.lng, item.lat],
            zoom: targetZoom,
            pitch: 0,
            duration: 2500,
            essential: true,
          });
        });

        // Add to map as MapLibre globe marker with back-hemisphere occlusion
        new maplibregl.Marker({
          element: el,
          opacityWhenCovered: 0,
        })
          .setLngLat([item.lng, item.lat])
          .addTo(map);

        activeLabels.push({
          element: el,
          innerElement: inner,
          data: item,
          width,
          height,
          startZoom,
          endZoom,
          maxBlur,
        });
      });

      // Initial execution of zero-overlap layout, atmospheric limb glow, and blur
      updateAtmosphereGlow();
      updateGlobeLabels();

      // Start moderate orbit spin
      lastSpinTime = performance.now();
      animFrameId = requestAnimationFrame(spinGlobe);
    });

    // Clamp pitch smoothly back to 0 when zooming out so the globe always stays centered in view
    const enforceZoomCameraBounds = () => {
      if (!mapRef.current) return;
      const z = map.getZoom();
      const isZoomingOut = z < prevZoom - 0.0005;
      prevZoom = z;

      const maxAllowedPitch =
        z <= 2.8 ? 0 : z >= 7.0 ? 60 : Math.round(((z - 2.8) / (7.0 - 2.8)) * 60);

      if (!isAdjustingPitch && (!isFlyingInRef.current || isZoomingOut)) {
        const currentMaxPitch = map.getMaxPitch();
        if (Math.abs(currentMaxPitch - maxAllowedPitch) >= 0.5 || (z <= 2.8 && map.getPitch() > 0.05)) {
          isAdjustingPitch = true;
          try {
            map.setMaxPitch(maxAllowedPitch);
          } finally {
            isAdjustingPitch = false;
          }
        }
      }

      if (z < 5.5) {
        if (map.touchPitch?.isEnabled()) map.touchPitch.disable();
        if (map.dragRotate?.isEnabled()) map.dragRotate.disable();
      } else {
        if (!map.touchPitch?.isEnabled()) map.touchPitch?.enable();
        if (!map.dragRotate?.isEnabled()) map.dragRotate?.enable();
      }
    };

    const syncZoomAnchorMode = () => {
      if (!mapRef.current || map.isZooming() || map.isMoving()) return;
      const z = map.getZoom();
      if (z < 4.5 && aroundMode !== 'center') {
        map.scrollZoom.disable();
        map.scrollZoom.enable({ around: 'center' });
        map.touchZoomRotate.disable();
        map.touchZoomRotate.enable({ around: 'center' });
        map.touchZoomRotate.disableRotation();
        aroundMode = 'center';
      } else if (z >= 4.5 && aroundMode !== 'pointer') {
        map.scrollZoom.disable();
        map.scrollZoom.enable();
        map.touchZoomRotate.disable();
        map.touchZoomRotate.enable();
        map.touchZoomRotate.enableRotation();
        aroundMode = 'pointer';
      }
    };

    const onZoom = () => {
      enforceZoomCameraBounds();
      scheduleLabelUpdate();
    };

    const onZoomOrMoveEnd = () => {
      if (isAdjustingPitch) return;
      isFlyingInRef.current = false;
      syncZoomAnchorMode();
      enforceZoomCameraBounds();
      scheduleLabelUpdate();
    };

    // Update zero-overlap layout and blur via RequestAnimationFrame on zoom and movement
    map.on('zoom', onZoom);
    map.on('move', scheduleLabelUpdate);
    map.on('pitch', updateAtmosphereGlow);
    map.on('zoomend', onZoomOrMoveEnd);
    map.on('moveend', onZoomOrMoveEnd);
    map.on('resize', updateAtmosphereGlow);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && mapContainer.current
        ? new ResizeObserver(() => {
            if (!mapRef.current) return;
            mapRef.current.resize();
            updateAtmosphereGlow();
          })
        : null;
    if (resizeObserver && mapContainer.current) {
      resizeObserver.observe(mapContainer.current);
    }

    let wheelTimer: ReturnType<typeof setTimeout>;

    const onUserInteractionStart = () => {
      userInteractingRef.current = true;
      isFlyingInRef.current = false;
      clearTimeout(idleTimer);
    };

    const onUserInteractionEnd = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        lastSpinTime = performance.now();
        userInteractingRef.current = false;
      }, 1200);
    };

    const onWheel = () => {
      userInteractingRef.current = true;
      isFlyingInRef.current = false;
      clearTimeout(idleTimer);
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        lastSpinTime = performance.now();
        userInteractingRef.current = false;
        syncZoomAnchorMode();
      }, 1000);
    };

    const onMapClick = () => {
      setSelectedHighlight(null);
    };

    map.on('click', onMapClick);
    map.on('mousedown', onUserInteractionStart);
    map.on('touchstart', onUserInteractionStart);
    map.on('dragstart', onUserInteractionStart);
    map.on('wheel', onWheel);

    map.on('touchend', onUserInteractionEnd);
    map.on('mouseup', onUserInteractionEnd);

    return () => {
      cancelAnimationFrame(animFrameId);
      clearTimeout(idleTimer);
      clearTimeout(wheelTimer);
      resizeObserver?.disconnect();
      journeyMarkersRef.current.forEach((m) => m.remove());
      journeyMarkersRef.current = [];
      map.off('click', onMapClick);
      map.off('zoom', onZoom);
      map.off('move', scheduleLabelUpdate);
      map.off('pitch', updateAtmosphereGlow);
      map.off('zoomend', onZoomOrMoveEnd);
      map.off('moveend', onZoomOrMoveEnd);
      map.off('resize', updateAtmosphereGlow);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Dynamically render highlights exclusively for the user's completed journeys
  useEffect(() => {
    if (!loaded || !mapRef.current) return;
    let cancelled = false;
    const geocodingIds = new Set<string>();

    const flyCameraToHighlight = (currentMap: maplibregl.Map, node: JourneyNode) => {
      userInteractingRef.current = true;
      isFlyingInRef.current = true;
      currentMap.setMaxPitch(0);
      currentMap.flyTo({
        center: [node.lng, Math.max(-65, Math.min(65, node.lat))],
        zoom: 2.35,
        pitch: 0,
        bearing: 0,
        duration: 1450,
        essential: true,
      });
      const resumeTimer = setTimeout(() => {
        isFlyingInRef.current = false;
        userInteractingRef.current = false;
      }, 2800);
      showcaseTimersRef.current.push(resumeTimer);
    };

    const resolveMissingTripCoordsInBackground = () => {
      const completedTrips = loadUnifiedUserCompletedTrips(activeUid);
      completedTrips.forEach((trip) => {
        const label = cleanHighlightLabel(trip);
        if (!label) return;
        const existingCoords = resolveCompletedTripCoords(trip, label);
        if (existingCoords) return;

        const key = String(trip?.id || label);
        if (geocodingIds.has(key)) return;
        geocodingIds.add(key);

        void geocodePlaceCoords(label).then((coord) => {
          if (cancelled || !coord) return;
          updateTripInStorage(
            {
              ...trip,
              coordinates: { lat: coord.lat, lng: coord.lng },
            },
            activeUid
          );
        });
      });
    };

    const renderCompletedHighlights = (evt?: Event) => {
      const currentMap = mapRef.current;
      if (!currentMap || cancelled) return;

      journeyMarkersRef.current.forEach((m) => m.remove());
      journeyMarkersRef.current = [];
      journeyPinElsRef.current = [];

      const nodes = getCompletedJourneyNodes(activeUid);
      const recentMeta = getRecentGlobeHighlightTrip(activeUid);
      const customCompletedId = String((evt as CustomEvent | undefined)?.detail?.completedTripId || '').trim();
      const prevIds = prevNodeIdsRef.current;
      const newlyAppearedNode = prevIds
        ? nodes.find((n) => !prevIds.has(n.id))
        : undefined;
      prevNodeIdsRef.current = new Set(nodes.map((n) => n.id));

      const focusTargetId = customCompletedId || recentMeta?.tripId || newlyAppearedNode?.id || '';
      const targetFocusNode = focusTargetId
        ? nodes.find((n) => n.id === focusTargetId)
        : undefined;

      // Also treat any trip completed in the last 3 minutes as newly highlighted visually
      const nowMs = Date.now();
      const recentCompletedIds = new Set<string>();
      if (targetFocusNode) recentCompletedIds.add(targetFocusNode.id);
      nodes.forEach((n) => {
        const completedAtMs = n.trip?.completedAt ? Date.parse(String(n.trip.completedAt)) : NaN;
        if (Number.isFinite(completedAtMs) && nowMs - completedAtMs <= 3 * 60 * 1000) {
          recentCompletedIds.add(n.id);
        }
      });

      setSelectedHighlight((prev) => {
        if (!prev) return null;
        return nodes.find((n) => n.id === prev.id) || null;
      });

      nodes.forEach((node) => {
        const isFresh = recentCompletedIds.has(node.id);
        const pinEl = document.createElement('button');
        pinEl.type = 'button';
        pinEl.setAttribute('aria-label', `Open quick review for ${node.name}`);
        pinEl.className = `globe-journey-pin-container bg-transparent border-0 p-0 focus:outline-none${
          isFresh ? ' is-new-highlight' : ''
        }`;

        const stack = document.createElement('div');
        stack.className = 'globe-highlight-stack';

        const haloRing = document.createElement('div');
        haloRing.className = 'globe-highlight-halo';

        const thumbWrap = document.createElement('div');
        thumbWrap.className = 'globe-highlight-thumb';

        const thumbImg = document.createElement('img');
        thumbImg.src = node.thumb;
        thumbImg.alt = node.name;
        thumbImg.referrerPolicy = 'no-referrer';
        thumbImg.style.width = '100%';
        thumbImg.style.height = '100%';
        thumbImg.style.objectFit = 'cover';
        thumbImg.style.display = 'block';
        thumbImg.onerror = () => {
          if (thumbImg.src !== DESTINATION_COVERS.defaultMountain) {
            thumbImg.src = DESTINATION_COVERS.defaultMountain;
          }
        };
        thumbWrap.appendChild(thumbImg);
        haloRing.appendChild(thumbWrap);

        const spire = document.createElement('div');
        spire.className = 'globe-highlight-spire';

        const anchorDot = document.createElement('div');
        anchorDot.className = 'globe-highlight-anchor';

        const nameplate = document.createElement('div');
        nameplate.className = 'globe-highlight-nameplate';
        nameplate.appendChild(createCountryFlagElement(node.countryCode || node.country || node.name, 16, 11));
        const labelText = document.createElement('span');
        labelText.textContent = node.name;
        nameplate.appendChild(labelText);

        stack.appendChild(haloRing);
        stack.appendChild(spire);
        stack.appendChild(anchorDot);
        stack.appendChild(nameplate);
        pinEl.appendChild(stack);

        pinEl.addEventListener('click', (e) => {
          e.stopPropagation();
          setFreshHighlightNode(null);
          setSelectedHighlight(node);
          userInteractingRef.current = true;
          isFlyingInRef.current = true;
          currentMap.setMaxPitch(60);
          currentMap.flyTo({
            center: [node.lng, node.lat],
            zoom: 14.5,
            pitch: 50,
            duration: 2500,
            essential: true,
          });
        });

        journeyPinElsRef.current.push({ id: node.id, el: pinEl });

        const marker = new maplibregl.Marker({
          element: pinEl,
          opacityWhenCovered: 0,
        })
          .setLngLat([node.lng, node.lat])
          .addTo(currentMap);

        journeyMarkersRef.current.push(marker);
      });

      if (targetFocusNode && flownTargetIdRef.current !== targetFocusNode.id) {
        flownTargetIdRef.current = targetFocusNode.id;
        clearRecentGlobeHighlightTrip(activeUid);
        setFreshHighlightNode(targetFocusNode);
        flyCameraToHighlight(currentMap, targetFocusNode);
      }

      resolveMissingTripCoordsInBackground();
    };

    renderCompletedHighlights();
    window.addEventListener('travelmate_trips_updated', renderCompletedHighlights);
    window.addEventListener('storage', renderCompletedHighlights);
    const unsubAuth = onAuthStateChanged(auth, () => renderCompletedHighlights());

    return () => {
      cancelled = true;
      showcaseTimersRef.current.forEach((t) => clearTimeout(t));
      showcaseTimersRef.current = [];
      window.removeEventListener('travelmate_trips_updated', renderCompletedHighlights);
      window.removeEventListener('storage', renderCompletedHighlights);
      unsubAuth();
      journeyMarkersRef.current.forEach((m) => m.remove());
      journeyMarkersRef.current = [];
      journeyPinElsRef.current = [];
    };
  }, [loaded, activeUid]);

  return (
    <div className={className || "relative w-full h-[calc(100vh-72px)] bg-[#020617] overflow-hidden select-none"}>
      {/* 1. Cosmic electric sapphire atmosphere back-glow radiating directly behind the globe */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, rgba(29, 78, 216, 0.44) 0%, rgba(14, 165, 233, 0.28) 28%, rgba(2, 6, 23, 0.88) 65%, #020617 100%)',
        }}
      />

      {/* 2. Sweeping Milky Way Galactic River / Stardust Nebula Stream */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {/* Soft cosmic dust clouds */}
        <div
          className="milkyway-galaxy-band absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[170vw] h-[460px]"
          style={{
            background:
              'radial-gradient(ellipse at 50% 50%, rgba(147, 51, 234, 0.22) 0%, rgba(59, 130, 246, 0.18) 28%, rgba(6, 182, 212, 0.15) 50%, rgba(236, 72, 153, 0.08) 70%, transparent 85%)',
            filter: 'blur(45px)',
          }}
        />
        {/* Dense Galactic Stardust Spine */}
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[140vw] h-[140px] -rotate-[26deg]"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(56, 189, 248, 0.14) 20%, rgba(192, 132, 252, 0.28) 45%, rgba(244, 114, 182, 0.22) 58%, rgba(56, 189, 248, 0.16) 78%, transparent 100%)',
            filter: 'blur(25px)',
          }}
        />
      </div>

      {/* 3. Milky Way Orbital Celestial Star Chain 1 (Electric Cyan & Amethyst Astrolabe Chain) */}
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
        style={{
          width: 'min(90vw, 90vh)',
          height: 'min(90vw, 90vh)',
          perspective: '1400px',
        }}
      >
        <div
          className="w-full h-full orbital-chain-ring-1 relative"
          style={{
            transformStyle: 'preserve-3d',
            transform: 'rotateX(68deg) rotateZ(-26deg)',
          }}
        >
          {/* SVG Orbit Track & Glowing Starlight Chain Links */}
          <svg className="absolute inset-0 w-full h-full" viewBox="0 0 500 500">
            <defs>
              <linearGradient id="milkywayRing1" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.85" />
                <stop offset="30%" stopColor="#818cf8" stopOpacity="0.8" />
                <stop offset="65%" stopColor="#c084fc" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.75" />
              </linearGradient>
              <filter id="chainGlow1" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
            </defs>
            {/* Outer subtle celestial guide orbit */}
            <circle
              cx="250"
              cy="250"
              r="238"
              fill="none"
              stroke="rgba(56, 189, 248, 0.25)"
              strokeWidth="1"
              strokeDasharray="2 8"
            />
            {/* Main glowing orbital chain ring */}
            <circle
              cx="250"
              cy="250"
              r="230"
              fill="none"
              stroke="url(#milkywayRing1)"
              strokeWidth="2.2"
              strokeDasharray="5 7"
              filter="url(#chainGlow1)"
            />
          </svg>

          {/* 16 Stellar Pearls / Glowing Beads linked along the Milky Way chain */}
          {Array.from({ length: 16 }).map((_, idx) => {
            const angle = (idx * 360) / 16;
            const rad = (angle * Math.PI) / 180;
            const r = 46; // percentage radius
            const x = 50 + r * Math.cos(rad);
            const y = 50 + r * Math.sin(rad);
            const isMajor = idx % 2 === 0;
            return (
              <div
                key={`star-bead-1-${idx}`}
                className="absolute -translate-x-1/2 -translate-y-1/2 stellar-node"
                style={{
                  left: `${x}%`,
                  top: `${y}%`,
                  animationDelay: `${idx * 0.22}s`,
                }}
              >
                <div
                  style={{
                    width: isMajor ? '8px' : '5px',
                    height: isMajor ? '8px' : '5px',
                    borderRadius: '50%',
                    background: isMajor ? '#ffffff' : '#a5f3fc',
                    boxShadow: isMajor
                      ? '0 0 12px 3px rgba(56, 189, 248, 0.95), 0 0 22px 6px rgba(129, 140, 248, 0.8)'
                      : '0 0 8px 2px rgba(56, 189, 248, 0.85)',
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. Milky Way Counter-Orbital Star Chain 2 (Golden Topaz & Pink Nebula Chain) */}
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
        style={{
          width: 'min(106vw, 106vh)',
          height: 'min(106vw, 106vh)',
          perspective: '1500px',
        }}
      >
        <div
          className="w-full h-full orbital-chain-ring-2 relative"
          style={{
            transformStyle: 'preserve-3d',
            transform: 'rotateX(74deg) rotateZ(38deg)',
          }}
        >
          <svg className="absolute inset-0 w-full h-full" viewBox="0 0 500 500">
            <defs>
              <linearGradient id="milkywayRing2" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.85" />
                <stop offset="35%" stopColor="#ec4899" stopOpacity="0.75" />
                <stop offset="70%" stopColor="#8b5cf6" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.7" />
              </linearGradient>
            </defs>
            <circle
              cx="250"
              cy="250"
              r="242"
              fill="none"
              stroke="url(#milkywayRing2)"
              strokeWidth="1.8"
              strokeDasharray="4 9"
            />
          </svg>

          {/* 12 Amber & Magenta Star Chain Beads */}
          {Array.from({ length: 12 }).map((_, idx) => {
            const angle = (idx * 360) / 12;
            const rad = (angle * Math.PI) / 180;
            const r = 48.4;
            const x = 50 + r * Math.cos(rad);
            const y = 50 + r * Math.sin(rad);
            return (
              <div
                key={`star-bead-2-${idx}`}
                className="absolute -translate-x-1/2 -translate-y-1/2 stellar-node"
                style={{
                  left: `${x}%`,
                  top: `${y}%`,
                  animationDelay: `${idx * 0.3}s`,
                }}
              >
                <div
                  style={{
                    width: '6px',
                    height: '6px',
                    borderRadius: '50%',
                    background: '#fef08a',
                    boxShadow: '0 0 10px 2px rgba(245, 158, 11, 0.9), 0 0 16px 4px rgba(236, 72, 153, 0.7)',
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* 5. Constellation Chains & Twinkling Star Clusters in Outer Galactic Space */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {/* Top-Right Milky Way Constellation Chain (Cassiopeia / Cygnus aesthetic) */}
        <div className="absolute top-10 right-14 opacity-80">
          <svg width="220" height="180" viewBox="0 0 220 180">
            {/* Constellation link lines */}
            <polyline
              points="20,40 70,25 120,65 170,45 205,100"
              fill="none"
              stroke="rgba(147, 197, 253, 0.45)"
              strokeWidth="1.2"
              strokeDasharray="3 3"
            />
            {/* Star vertices */}
            <circle cx="20" cy="40" r="3" fill="#ffffff" filter="drop-shadow(0 0 6px #38bdf8)" />
            <circle cx="70" cy="25" r="4" fill="#a5f3fc" filter="drop-shadow(0 0 8px #38bdf8)" />
            <circle cx="120" cy="65" r="3.5" fill="#ffffff" filter="drop-shadow(0 0 6px #818cf8)" />
            <circle cx="170" cy="45" r="4.5" fill="#fef08a" filter="drop-shadow(0 0 8px #f59e0b)" />
            <circle cx="205" cy="100" r="3" fill="#ffffff" filter="drop-shadow(0 0 6px #38bdf8)" />
          </svg>
        </div>

        {/* Bottom-Left Milky Way Constellation Chain (Centaurus / Southern Cross aesthetic) */}
        <div className="absolute bottom-16 left-12 opacity-80">
          <svg width="200" height="160" viewBox="0 0 200 160">
            <polyline
              points="30,120 75,80 125,95 165,40"
              fill="none"
              stroke="rgba(192, 132, 252, 0.45)"
              strokeWidth="1.2"
              strokeDasharray="3 3"
            />
            <circle cx="30" cy="120" r="3.5" fill="#c084fc" filter="drop-shadow(0 0 6px #c084fc)" />
            <circle cx="75" cy="80" r="4.5" fill="#ffffff" filter="drop-shadow(0 0 8px #38bdf8)" />
            <circle cx="125" cy="95" r="3" fill="#fbcfe8" filter="drop-shadow(0 0 6px #ec4899)" />
            <circle cx="165" cy="40" r="4" fill="#a5f3fc" filter="drop-shadow(0 0 8px #38bdf8)" />
          </svg>
        </div>

        {/* Scattered 4-point stellar diamonds (✦) with twinkling animation */}
        <div className="absolute top-[18%] left-[15%] text-cyan-200 text-sm twinkle-star drop-shadow-[0_0_8px_#38bdf8]">
          ✦
        </div>
        <div className="absolute top-[32%] right-[18%] text-purple-200 text-xs twinkle-star drop-shadow-[0_0_8px_#c084fc] [animation-delay:1.2s]">
          ✦
        </div>
        <div className="absolute bottom-[28%] left-[22%] text-amber-200 text-xs twinkle-star drop-shadow-[0_0_8px_#f59e0b] [animation-delay:2.1s]">
          ✦
        </div>
        <div className="absolute bottom-[22%] right-[24%] text-blue-200 text-base twinkle-star drop-shadow-[0_0_10px_#60a5fa] [animation-delay:0.7s]">
          ✦
        </div>
      </div>

      {/* 6. Dynamic Background Atmosphere Corona (diffuse Rayleigh scatter behind Earth) */}
      <div
        ref={haloBackRef}
        className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, rgba(37, 99, 235, 0.45) 0%, rgba(14, 165, 233, 0.30) 42%, rgba(56, 189, 248, 0.15) 66%, transparent 84%)',
          filter: 'blur(28px)',
        }}
      />

      {/* 7. High-Quality Animated Starfield drifting slowly across deep space */}
      <AnimatedStarfield />

      {/* Pure Fullscreen Satellite Map & Globe Canvas */}
      <div ref={mapContainer} className="relative z-10 w-full h-full cursor-grab active:cursor-grabbing outline-none" />

      {/* Subtle Semi-Transparent Atmospheric Blue Glow around 3D Globe Edges */}
      <div
        ref={haloRef}
        className="absolute z-[15] -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none"
        style={{
          boxShadow: `
            0 0 12px 2px rgba(56, 189, 248, 0.52),
            0 0 28px 6px rgba(14, 165, 233, 0.38),
            0 0 62px 14px rgba(37, 99, 235, 0.26),
            0 0 108px 26px rgba(29, 78, 216, 0.16),
            inset 0 0 20px 4px rgba(56, 189, 248, 0.38),
            inset 0 0 7px 1.5px rgba(224, 242, 254, 0.65)
          `,
          border: '1px solid rgba(186, 230, 253, 0.40)',
          mixBlendMode: 'screen',
        }}
      />

      {/* Atmospheric dark border vignette */}
      <div className="absolute inset-0 pointer-events-none z-20 shadow-[inset_0_0_80px_rgba(2,6,23,0.85)]" />

      {/* Newly Completed Trip Highlight Action Banner */}
      {freshHighlightNode && !selectedHighlight && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 max-w-[92%] sm:max-w-md flex items-center gap-2.5 pl-3 pr-2 py-2 rounded-full bg-slate-950/90 backdrop-blur-xl border border-emerald-400/45 shadow-[0_10px_30px_rgba(2,6,23,0.85)] text-white">
          <img
            src={freshHighlightNode.thumb}
            alt={freshHighlightNode.name}
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-full object-cover border border-emerald-300/60 shrink-0"
          />
          <div className="min-w-0 text-xs leading-tight pr-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              Trip Highlight Added
            </div>
            <div className="font-bold text-white truncate max-w-[160px] sm:max-w-[210px]">
              {freshHighlightNode.name}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const target = freshHighlightNode;
              setFreshHighlightNode(null);
              setSelectedHighlight(target);
              const currentMap = mapRef.current;
              if (currentMap) {
                userInteractingRef.current = true;
                isFlyingInRef.current = true;
                currentMap.setMaxPitch(60);
                currentMap.flyTo({
                  center: [target.lng, target.lat],
                  zoom: 14.5,
                  pitch: 50,
                  duration: 2200,
                  essential: true,
                });
              }
            }}
            className="px-3 py-1.5 rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 text-slate-950 text-[11px] font-extrabold whitespace-nowrap cursor-pointer hover:brightness-110 transition"
          >
            Inspect
          </button>
          <button
            type="button"
            onClick={() => setFreshHighlightNode(null)}
            aria-label="Dismiss highlight notice"
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Completed Journey Quick Review Card (shown only after clicking a highlight) */}
      {selectedHighlight && quickReview && (
        <div
          role="dialog"
          aria-label={`Quick review for ${quickReview.title}`}
          className="absolute bottom-3 left-3 right-3 sm:left-4 sm:right-auto sm:w-[388px] max-h-[calc(100%-24px)] overflow-y-auto z-30 rounded-2xl bg-slate-950/92 backdrop-blur-xl border border-sky-400/25 shadow-[0_24px_60px_rgba(2,6,23,0.92)] text-white"
        >
          {/* Hero Cover Banner with Scrim & Overlaid Destination Title */}
          <div className="relative h-28 w-full bg-slate-900 overflow-hidden">
            <img
              src={selectedHighlight.thumb}
              alt={quickReview.destination}
              referrerPolicy="no-referrer"
              onError={(e) => {
                const imgEl = e.currentTarget;
                if (imgEl.src !== DESTINATION_COVERS.defaultMountain) {
                  imgEl.src = DESTINATION_COVERS.defaultMountain;
                }
              }}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/55 to-black/25" />

            <button
              type="button"
              onClick={() => setSelectedHighlight(null)}
              aria-label="Close quick review"
              className="absolute top-2.5 right-2.5 min-h-[40px] min-w-[40px] rounded-xl bg-black/55 hover:bg-black/75 border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer backdrop-blur-sm"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="absolute bottom-2.5 left-4 right-14">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-sky-300/95 truncate">
                <CountryFlag
                  code={quickReview.countryCode || quickReview.country}
                  name={quickReview.country}
                  width={17}
                  height={12}
                />
                <span className="truncate">
                  {quickReview.country && !quickReview.destination.toLowerCase().includes(quickReview.country.toLowerCase())
                    ? `${quickReview.destination}, ${quickReview.country}`
                    : quickReview.destination}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-300 font-semibold shrink-0">Completed</span>
              </div>
              <h3 className="text-base font-bold leading-snug text-white truncate mt-0.5">
                {quickReview.title}
              </h3>
            </div>
          </div>

          <div className="p-4 pt-3 space-y-3">
            {/* Key Trip Metrics Bar (tabular-nums, hairline dividers) */}
            <div className="grid grid-cols-3 divide-x divide-white/10 border-y border-white/10 py-2.5">
              <div className="pr-2 min-w-0">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-sky-400 shrink-0" />
                  <span>Duration</span>
                </div>
                <div className="text-[13px] font-bold text-white tabular-nums mt-0.5 truncate">
                  {quickReview.daysCount} {quickReview.daysCount === 1 ? 'Day' : 'Days'}
                </div>
              </div>
              <div className="px-3 min-w-0">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Compass className="w-3 h-3 text-cyan-400 shrink-0" />
                  <span>Distance</span>
                </div>
                <div className="text-[13px] font-bold text-white tabular-nums mt-0.5 truncate">
                  {quickReview.distanceKm > 0 ? `${quickReview.distanceKm.toLocaleString('en-IN')} km` : 'Local'}
                </div>
              </div>
              <div className="pl-3 min-w-0">
                <div className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Wallet className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span>Budget</span>
                </div>
                <div className="text-[13px] font-bold text-emerald-300 tabular-nums mt-0.5 truncate">
                  ₹{quickReview.budgetCost.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            {/* Route, Travel Mode & Dates */}
            {(quickReview.routeText || quickReview.mode || quickReview.dateLabel) && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5 text-sky-300 font-medium truncate max-w-full">
                  <Route className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{quickReview.routeText}</span>
                </span>
                {quickReview.mode && (
                  <>
                    <span aria-hidden="true" className="text-slate-500">·</span>
                    <span className="text-slate-200 font-medium">{quickReview.mode}</span>
                  </>
                )}
                {quickReview.dateLabel && (
                  <>
                    <span aria-hidden="true" className="text-slate-500">·</span>
                    <span className="text-slate-400">{quickReview.dateLabel}</span>
                  </>
                )}
              </div>
            )}

            {/* Concise Editorial Highlights */}
            {(quickReview.highlights.length > 0 || quickReview.description) && (
              <div className="pt-2.5 border-t border-white/10">
                <div className="text-xs font-semibold text-slate-300 mb-1.5">
                  Journey Highlights
                </div>
                {quickReview.highlights.length > 0 ? (
                  <ul className="space-y-1.5">
                    {quickReview.highlights.map((item, idx) => (
                      <li
                        key={`${selectedHighlight.id}-hl-${idx}`}
                        className="text-xs text-slate-200 flex items-start gap-2 leading-snug"
                      >
                        <span className="font-mono text-[11px] text-sky-400 tabular-nums shrink-0 mt-0.5">
                          0{idx + 1}
                        </span>
                        <span className="line-clamp-1">{item}</span>
                      </li>
                    ))}
                    {quickReview.totalDaysPlanned > quickReview.highlights.length && (
                      <li className="text-[11px] text-slate-400 pl-6">
                        +{quickReview.totalDaysPlanned - quickReview.highlights.length} more days in full itinerary
                      </li>
                    )}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-300 leading-relaxed line-clamp-2">
                    {quickReview.description}
                  </p>
                )}
              </div>
            )}

            {/* Actions */}
            <div className="pt-1 flex items-center gap-2">
              {selectedHighlight.trip && (
                <button
                  type="button"
                  onClick={() => setFullDetailTrip(selectedHighlight.trip)}
                  className="flex-1 min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:brightness-110 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer whitespace-nowrap"
                >
                  <span>View Full Trip</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const map = mapRef.current;
                  if (map) {
                    isFlyingInRef.current = false;
                    userInteractingRef.current = false;
                    map.setMaxPitch(0);
                    map.flyTo({
                      center: [selectedHighlight.lng, Math.max(-45, Math.min(45, selectedHighlight.lat))],
                      zoom: 1.65,
                      pitch: 0,
                      bearing: 0,
                      duration: 1400,
                      essential: true,
                    });
                  }
                  setSelectedHighlight(null);
                }}
                className="min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Globe</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Completed Trip Detail Screen rendered via portal above container overflow */}
      {fullDetailTrip &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[1200]">
            <TripDetailScreen
              trip={fullDetailTrip}
              isOngoing={false}
              onBack={() => setFullDetailTrip(null)}
              onUpdateTrip={(updated) => {
                updateTripInStorage(updated);
                setFullDetailTrip(updated);
              }}
            />
          </div>,
          document.body
        )}

      {/* Loading state indicator */}
      {!loaded && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#020617] z-50">
          <div className="w-12 h-12 rounded-full border-3 border-cyan-400/20 border-t-cyan-400 animate-spin mb-3" />
          <div className="text-white font-medium text-xs tracking-wider uppercase opacity-80">
            Loading Satellite Earth...
          </div>
        </div>
      )}
    </div>
  );
}
