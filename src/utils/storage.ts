import { Trip } from '../types/travel';
import { PRESET_TRIPS } from '../data/presetTrips';

const STORAGE_KEY = 'travelmate_trips_v1';
const ACTIVE_TRIP_KEY = 'travelmate_active_trip_id_v1';

export function loadStoredTrips(): Trip[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      saveStoredTrips(PRESET_TRIPS);
      return PRESET_TRIPS;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    return PRESET_TRIPS;
  } catch (e) {
    console.error('Failed to load trips from storage:', e);
    return PRESET_TRIPS;
  }
}

export function saveStoredTrips(trips: Trip[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trips));
  } catch (e) {
    console.error('Failed to save trips to storage:', e);
  }
}

export function getActiveTripId(trips: Trip[]): string {
  try {
    const stored = localStorage.getItem(ACTIVE_TRIP_KEY);
    if (stored && trips.some(t => t.id === stored)) {
      return stored;
    }
  } catch (e) {
    // ignore
  }
  return trips[0]?.id || '';
}

export function setActiveTripId(tripId: string): void {
  try {
    localStorage.setItem(ACTIVE_TRIP_KEY, tripId);
  } catch (e) {
    // ignore
  }
}

export function getTripDurationDays(start: string, end: string): number {
  if (!start || !end) return 1;
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  if (isNaN(s) || isNaN(e)) return 1;
  const diffDays = Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, diffDays);
}

export function getTripCountdown(startDate: string): { label: string; daysLeft: number; isPast: boolean; isOngoing: boolean } {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(startDate);
  target.setHours(0, 0, 0, 0);

  const diffTime = target.getTime() - now.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return { label: 'Today! Safe travels! ✈️', daysLeft: 0, isPast: false, isOngoing: true };
  } else if (diffDays > 0) {
    return { label: `In ${diffDays} days`, daysLeft: diffDays, isPast: false, isOngoing: false };
  } else {
    return { label: `${Math.abs(diffDays)} days ago`, daysLeft: diffDays, isPast: true, isOngoing: false };
  }
}
