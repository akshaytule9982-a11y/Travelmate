import { Trip, ItineraryDay, Activity } from '../types/travel';
import { PRESET_TRIPS } from '../data/presetTrips';

const TRIPS_STORAGE_KEY = 'travelmate_user_trips';

// Pre-seeded trips if user storage is empty
const INITIAL_TRIPS: Trip[] = [...PRESET_TRIPS];

export function getStoredTrips(): Trip[] {
  try {
    const raw = localStorage.getItem(TRIPS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Filter out any previously generated kedarnath prompt trips
        const cleaned = parsed.filter(
          (t: Trip) => t.id !== 'trip-kedarnath-yatra' && !t.title?.toLowerCase().includes('kedarnath')
        );
        if (cleaned.length !== parsed.length) {
          localStorage.setItem(TRIPS_STORAGE_KEY, JSON.stringify(cleaned));
        }
        return cleaned.length > 0 ? cleaned : INITIAL_TRIPS;
      }
    }
  } catch (err) {
    console.error('Failed to load trips from storage:', err);
  }
  // Initialize with initial trips
  localStorage.setItem(TRIPS_STORAGE_KEY, JSON.stringify(INITIAL_TRIPS));
  return INITIAL_TRIPS;
}

export function saveStoredTrips(trips: Trip[]): void {
  try {
    localStorage.setItem(TRIPS_STORAGE_KEY, JSON.stringify(trips));
    // Trigger custom event so any active hook/component updates immediately
    window.dispatchEvent(new Event('travelmate_trips_updated'));
  } catch (err) {
    console.error('Failed to save trips to storage:', err);
  }
}

export function getTripById(id: string): Trip | undefined {
  const trips = getStoredTrips();
  return trips.find((t) => t.id === id);
}

export function createTrip(tripData: Partial<Trip>): Trip {
  const trips = getStoredTrips();
  const id = tripData.id || `trip-${Date.now()}`;
  
  // Auto-generate days if dates provided
  let days: ItineraryDay[] = tripData.days || [];
  if (days.length === 0 && tripData.startDate && tripData.endDate) {
    const start = new Date(tripData.startDate);
    const end = new Date(tripData.endDate);
    const diffTime = Math.abs(end.getTime() - start.getTime());
    const dayCount = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1);

    for (let i = 1; i <= dayCount; i++) {
      const currentDate = new Date(start);
      currentDate.setDate(start.getDate() + (i - 1));
      const dateStr = currentDate.toISOString().split('T')[0];

      days.push({
        dayNumber: i,
        date: dateStr,
        title: i === 1 ? 'Arrival & First Explorations' : i === dayCount ? 'Departure & Souvenir Day' : `Day ${i} Explorations`,
        summary: `Planned adventures for day ${i} in ${tripData.destination || 'destination'}.`,
        activities: [],
      });
    }
  } else if (days.length === 0) {
    // Default 1 day
    days = [
      {
        dayNumber: 1,
        date: tripData.startDate || new Date().toISOString().split('T')[0],
        title: 'Arrival & Welcome',
        summary: 'Check into hotel and take an evening walking tour.',
        activities: [],
      },
    ];
  }

  const newTrip: Trip = {
    id,
    title: tripData.title || 'My New Journey',
    destination: tripData.destination || 'Global Destination',
    country: tripData.country || 'World',
    startDate: tripData.startDate || new Date().toISOString().split('T')[0],
    endDate: tripData.endDate || new Date(Date.now() + 86400000 * 4).toISOString().split('T')[0],
    coverImage:
      tripData.coverImage ||
      'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
    currency: tripData.currency || 'USD',
    budgetTotal: tripData.budgetTotal || 1500,
    travelStyle: tripData.travelStyle || 'Solo',
    days,
    expenses: tripData.expenses || [],
    packingList: tripData.packingList || [],
    documents: tripData.documents || [],
    guide: tripData.guide || {
      timezone: 'Local Time',
      currency: tripData.currency || 'USD',
      voltage: '220V',
      plugTypes: ['Universal'],
      tippingCulture: 'Standard 10-15%',
      emergencyContacts: [{ label: 'Emergency', number: '112', description: 'Universal Emergency Number' }],
      topTips: ['Keep digital and physical copies of your travel documents.'],
      mustTryFoods: [],
      phrases: [],
    },
  };

  const updated = [newTrip, ...trips];
  saveStoredTrips(updated);
  return newTrip;
}

export function updateTrip(id: string, updates: Partial<Trip>): Trip | undefined {
  const trips = getStoredTrips();
  const index = trips.findIndex((t) => t.id === id);
  if (index === -1) return undefined;

  const existing = trips[index];
  const updatedTrip: Trip = {
    ...existing,
    ...updates,
    id: existing.id, // preserve id
  };

  trips[index] = updatedTrip;
  saveStoredTrips(trips);
  return updatedTrip;
}

export function deleteTrip(id: string): boolean {
  const trips = getStoredTrips();
  const filtered = trips.filter((t) => t.id !== id);
  if (filtered.length === trips.length) return false;

  saveStoredTrips(filtered);
  return true;
}

// Activity & Day Operations
export function addActivityToDay(
  tripId: string,
  dayNumber: number,
  activityData: Omit<Activity, 'id'>
): Trip | undefined {
  const trip = getTripById(tripId);
  if (!trip) return undefined;

  const day = trip.days.find((d) => d.dayNumber === dayNumber);
  if (!day) return undefined;

  const newActivity: Activity = {
    ...activityData,
    id: `act-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    completed: activityData.completed ?? false,
  };

  day.activities.push(newActivity);
  return updateTrip(tripId, { days: [...trip.days] });
}

export function updateActivity(
  tripId: string,
  dayNumber: number,
  activityId: string,
  updates: Partial<Activity>
): Trip | undefined {
  const trip = getTripById(tripId);
  if (!trip) return undefined;

  const day = trip.days.find((d) => d.dayNumber === dayNumber);
  if (!day) return undefined;

  const actIndex = day.activities.findIndex((a) => a.id === activityId);
  if (actIndex === -1) return undefined;

  day.activities[actIndex] = {
    ...day.activities[actIndex],
    ...updates,
    id: activityId,
  };

  return updateTrip(tripId, { days: [...trip.days] });
}

export function deleteActivity(
  tripId: string,
  dayNumber: number,
  activityId: string
): Trip | undefined {
  const trip = getTripById(tripId);
  if (!trip) return undefined;

  const day = trip.days.find((d) => d.dayNumber === dayNumber);
  if (!day) return undefined;

  day.activities = day.activities.filter((a) => a.id !== activityId);
  return updateTrip(tripId, { days: [...trip.days] });
}

export function addDayToTrip(tripId: string, customTitle?: string): Trip | undefined {
  const trip = getTripById(tripId);
  if (!trip) return undefined;

  const nextDayNumber = trip.days.length + 1;
  let dateStr = '';
  if (trip.days.length > 0) {
    const lastDate = new Date(trip.days[trip.days.length - 1].date);
    lastDate.setDate(lastDate.getDate() + 1);
    dateStr = lastDate.toISOString().split('T')[0];
  } else {
    dateStr = trip.startDate;
  }

  const newDay: ItineraryDay = {
    dayNumber: nextDayNumber,
    date: dateStr,
    title: customTitle || `Day ${nextDayNumber} Exploration`,
    summary: `Activities and itinerary for Day ${nextDayNumber}.`,
    activities: [],
  };

  trip.days.push(newDay);
  return updateTrip(tripId, { days: [...trip.days], endDate: dateStr });
}

export function deleteDayFromTrip(tripId: string, dayNumber: number): Trip | undefined {
  const trip = getTripById(tripId);
  if (!trip) return undefined;

  const updatedDays = trip.days
    .filter((d) => d.dayNumber !== dayNumber)
    .map((d, idx) => ({ ...d, dayNumber: idx + 1 }));

  return updateTrip(tripId, { days: updatedDays });
}
