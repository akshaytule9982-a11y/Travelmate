export type TravelStyle = 'Solo' | 'Couple' | 'Family' | 'Friends' | 'Backpacking' | 'Luxury' | 'Adventure';

export type ActivityCategory = 
  | 'sightseeing' 
  | 'food' 
  | 'transport' 
  | 'lodging' 
  | 'adventure' 
  | 'culture' 
  | 'shopping' 
  | 'relaxation';

export interface Activity {
  id: string;
  time: string; // e.g. "09:30 AM"
  endTime?: string;
  title: string;
  category: ActivityCategory;
  location: string;
  cost?: number;
  notes?: string;
  bookingRef?: string;
  completed: boolean;
  mapQuery?: string;
}

export interface ItineraryDay {
  dayNumber: number;
  date: string; // "2026-10-18"
  title: string;
  summary?: string;
  activities: Activity[];
}

export type ExpenseCategory = 
  | 'transport' 
  | 'lodging' 
  | 'food' 
  | 'activities' 
  | 'shopping' 
  | 'emergency' 
  | 'other';

export interface Expense {
  id: string;
  title: string;
  amount: number;
  currency: string;
  category: ExpenseCategory;
  date: string;
  paymentMethod: 'Card' | 'Cash' | 'Mobile';
  notes?: string;
  splitCount?: number;
}

export type PackingCategory = 
  | 'clothing' 
  | 'electronics' 
  | 'toiletries' 
  | 'documents' 
  | 'health' 
  | 'gear';

export interface PackingItem {
  id: string;
  name: string;
  category: PackingCategory;
  packed: boolean;
  quantity: number;
  isEssential: boolean;
}

export interface TravelDocument {
  id: string;
  type: 'Flight' | 'Hotel' | 'Train' | 'Car' | 'Insurance' | 'Ticket' | 'Other';
  title: string;
  confirmationCode: string;
  provider: string;
  date: string;
  notes?: string;
  fileHint?: string;
}

export interface EmergencyContact {
  label: string;
  number: string;
  description: string;
}

export interface PhraseItem {
  phrase: string;
  translation: string;
  pronunciation: string;
  category: 'Greetings' | 'Dining' | 'Directions' | 'Emergency' | 'Numbers & Shopping';
  langCode: string; // e.g. "ja-JP", "it-IT", "fr-FR"
}

export interface DestinationGuide {
  timezone: string;
  currency: string;
  voltage: string;
  plugTypes: string[];
  tippingCulture: string;
  emergencyContacts: EmergencyContact[];
  topTips: string[];
  mustTryFoods: { name: string; desc: string }[];
  phrases: PhraseItem[];
}

export interface Trip {
  id: string;
  title: string;
  destination: string;
  country: string;
  startDate: string;
  endDate: string;
  coverImage: string;
  currency: string;
  budgetTotal: number;
  travelStyle: TravelStyle;
  days: ItineraryDay[];
  expenses: Expense[];
  packingList: PackingItem[];
  documents: TravelDocument[];
  guide: DestinationGuide;
}
