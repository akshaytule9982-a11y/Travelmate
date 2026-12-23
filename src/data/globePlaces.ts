export type PlaceStatus = 'visited' | 'future';

export interface GlobePlace {
  lat: number;
  lng: number;
  name: string;
  type: 'visited' | 'future' | 'country' | 'state' | 'city';
  status?: PlaceStatus;
  color?: string; // Specific color identifier
  size?: number;
  dotRadius?: number;
  main?: boolean;
  home?: boolean;
  tripId?: string;
  country?: string;
  state?: string;
  targetDate?: string;
  notes?: string;
  coverImage?: string;
  level?: 'country' | 'state' | 'major' | 'regional' | 'local';
}

// 1. Visited highlights - Cyan & Emerald palette with HD Cover Photos
export const VISITED_PLACES: GlobePlace[] = [
  {
    lat: 30.73,
    lng: 79.06,
    name: 'Kedarnath',
    type: 'visited',
    status: 'visited',
    color: '#00C6FF',
    size: 1.15,
    dotRadius: 0.85,
    main: true,
    tripId: 'kedarnath',
    country: 'India',
    state: 'Uttarakhand',
    coverImage: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?w=600&q=80',
  },
  {
    lat: 18.52,
    lng: 73.85,
    name: 'Pune (Home)',
    type: 'visited',
    status: 'visited',
    color: '#00FF88',
    size: 0.95,
    dotRadius: 0.7,
    home: true,
    tripId: 'pune',
    country: 'India',
    state: 'Maharashtra',
    coverImage: 'https://images.unsplash.com/photo-1572979241487-79cb24e9937d?w=600&q=80',
  },
  {
    lat: 64.963,
    lng: -19.02,
    name: 'Iceland',
    type: 'visited',
    status: 'visited',
    color: '#00C6FF',
    size: 0.85,
    dotRadius: 0.6,
    tripId: 'iceland',
    country: 'Iceland',
    coverImage: 'https://images.unsplash.com/photo-1504893524553-b855bce32c67?w=600&q=80',
  },
  {
    lat: 46.52,
    lng: 2.2,
    name: 'France',
    type: 'visited',
    status: 'visited',
    color: '#38BDF8',
    size: 0.8,
    dotRadius: 0.55,
    tripId: 'france',
    country: 'France',
    coverImage: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?w=600&q=80',
  },
  {
    lat: 25.20,
    lng: 55.27,
    name: 'Dubai',
    type: 'visited',
    status: 'visited',
    color: '#00C6FF',
    size: 0.8,
    dotRadius: 0.55,
    tripId: 'dubai',
    country: 'UAE',
    coverImage: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?w=600&q=80',
  },
  {
    lat: 13.75,
    lng: 100.50,
    name: 'Thailand',
    type: 'visited',
    status: 'visited',
    color: '#38BDF8',
    size: 0.8,
    dotRadius: 0.55,
    tripId: 'thailand',
    country: 'Thailand',
    coverImage: 'https://images.unsplash.com/photo-1552465011-b4e21bf6e79a?w=600&q=80',
  },
  {
    lat: -8.34,
    lng: 115.09,
    name: 'Bali',
    type: 'visited',
    status: 'visited',
    color: '#00C6FF',
    size: 0.8,
    dotRadius: 0.55,
    tripId: 'bali',
    country: 'Indonesia',
    coverImage: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?w=600&q=80',
  },
  {
    lat: -25.27,
    lng: 133.77,
    name: 'Australia',
    type: 'visited',
    status: 'visited',
    color: '#38BDF8',
    size: 0.8,
    dotRadius: 0.55,
    tripId: 'australia',
    country: 'Australia',
    coverImage: 'https://images.unsplash.com/photo-1506973035872-a4ec16b8e8d9?w=600&q=80',
  },
];

// 2. Future travel destinations - Custom color identifiers (Gold, Violet, Coral, Pink)
export const FUTURE_PLACES: GlobePlace[] = [
  {
    lat: 35.0116,
    lng: 135.7681,
    name: 'Kyoto',
    type: 'future',
    status: 'future',
    color: '#F59E0B',
    size: 0.95,
    dotRadius: 0.75,
    country: 'Japan',
    targetDate: 'Spring 2026',
    notes: 'Cherry blossom season & Arashiyama bamboo grove',
    coverImage: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?w=600&q=80',
  },
  {
    lat: 36.3932,
    lng: 25.4615,
    name: 'Santorini',
    type: 'future',
    status: 'future',
    color: '#EC4899',
    size: 0.95,
    dotRadius: 0.75,
    country: 'Greece',
    targetDate: 'Autumn 2026',
    notes: 'Caldera sunset & whitewashed cliffside villas',
    coverImage: 'https://images.unsplash.com/photo-1570077188670-e3a8d69ac5ff?w=600&q=80',
  },
  {
    lat: 46.5197,
    lng: 7.9626,
    name: 'Swiss Alps',
    type: 'future',
    status: 'future',
    color: '#A855F7',
    size: 0.95,
    dotRadius: 0.75,
    country: 'Switzerland',
    targetDate: 'Winter 2026',
    notes: 'Glacier Express railway & Jungfraujoch summit',
    coverImage: 'https://images.unsplash.com/photo-1530122037265-a5f1f91d3b99?w=600&q=80',
  },
  {
    lat: -13.1631,
    lng: -72.5450,
    name: 'Machu Picchu',
    type: 'future',
    status: 'future',
    color: '#10B981',
    size: 0.95,
    dotRadius: 0.75,
    country: 'Peru',
    targetDate: 'Summer 2027',
    notes: 'Inca Trail hike & ancient sacred sanctuary',
    coverImage: 'https://images.unsplash.com/photo-1526392060635-9d6019884377?w=600&q=80',
  },
];

export const FUTURE_COLOR_PALETTES = [
  { name: 'Amber Gold', hex: '#F59E0B', label: 'Bucket List', emoji: '🟡', desc: 'Top Priority' },
  { name: 'Neon Violet', hex: '#A855F7', label: 'Dream Adventure', emoji: '🟣', desc: 'Dream expedition' },
  { name: 'Sunset Coral', hex: '#FF5757', label: 'Next Priority', emoji: '🔴', desc: 'Upcoming adventure' },
  { name: 'Emerald Nature', hex: '#10B981', label: 'Nature & Trek', emoji: '🟢', desc: 'Nature escape' },
  { name: 'Rose Pink', hex: '#EC4899', label: 'Cultural Tour', emoji: '🌸', desc: 'Cultural journey' },
  { name: 'Sky Cyan', hex: '#00C6FF', label: 'Coastal Escape', emoji: '🔵', desc: 'Island getaway' },
];

export const FUTURE_DESTINATIONS = FUTURE_PLACES;
export const COLOR_IDENTIFIERS = FUTURE_COLOR_PALETTES;

// 3. World Countries - Visible across zoom levels as prominent geographical titles
export const WORLD_COUNTRIES: GlobePlace[] = [
  { lat: 22.00, lng: 79.00, name: 'INDIA', type: 'country', color: '#FFFFFF', size: 1.05, dotRadius: 0, level: 'country' },
  { lat: 38.00, lng: -97.00, name: 'UNITED STATES', type: 'country', color: '#FFFFFF', size: 1.0, dotRadius: 0, level: 'country' },
  { lat: 46.50, lng: 2.50, name: 'FRANCE', type: 'country', color: '#FFFFFF', size: 0.95, dotRadius: 0, level: 'country' },
  { lat: 54.50, lng: -2.50, name: 'UNITED KINGDOM', type: 'country', color: '#FFFFFF', size: 0.9, dotRadius: 0, level: 'country' },
  { lat: 51.16, lng: 10.45, name: 'GERMANY', type: 'country', color: '#FFFFFF', size: 0.9, dotRadius: 0, level: 'country' },
  { lat: 42.50, lng: 12.50, name: 'ITALY', type: 'country', color: '#FFFFFF', size: 0.9, dotRadius: 0, level: 'country' },
  { lat: 40.20, lng: -3.50, name: 'SPAIN', type: 'country', color: '#FFFFFF', size: 0.9, dotRadius: 0, level: 'country' },
  { lat: 46.81, lng: 8.22, name: 'SWITZERLAND', type: 'country', color: '#FFFFFF', size: 0.85, dotRadius: 0, level: 'country' },
  { lat: 64.96, lng: -19.02, name: 'ICELAND', type: 'country', color: '#FFFFFF', size: 0.9, dotRadius: 0, level: 'country' },
  { lat: 23.42, lng: 53.84, name: 'UNITED ARAB EMIRATES', type: 'country', color: '#FFFFFF', size: 0.88, dotRadius: 0, level: 'country' },
  { lat: 15.50, lng: 101.00, name: 'THAILAND', type: 'country', color: '#FFFFFF', size: 0.9, dotRadius: 0, level: 'country' },
  { lat: -2.00, lng: 118.00, name: 'INDONESIA', type: 'country', color: '#FFFFFF', size: 0.95, dotRadius: 0, level: 'country' },
  { lat: -25.27, lng: 133.77, name: 'AUSTRALIA', type: 'country', color: '#FFFFFF', size: 1.0, dotRadius: 0, level: 'country' },
  { lat: 36.20, lng: 138.25, name: 'JAPAN', type: 'country', color: '#FFFFFF', size: 0.95, dotRadius: 0, level: 'country' },
  { lat: 56.13, lng: -106.34, name: 'CANADA', type: 'country', color: '#FFFFFF', size: 1.0, dotRadius: 0, level: 'country' },
  { lat: -14.23, lng: -51.92, name: 'BRAZIL', type: 'country', color: '#FFFFFF', size: 0.95, dotRadius: 0, level: 'country' },
  { lat: 26.82, lng: 30.80, name: 'EGYPT', type: 'country', color: '#FFFFFF', size: 0.9, dotRadius: 0, level: 'country' },
  { lat: -30.55, lng: 22.93, name: 'SOUTH AFRICA', type: 'country', color: '#FFFFFF', size: 0.9, dotRadius: 0, level: 'country' },
  { lat: -40.90, lng: 174.88, name: 'NEW ZEALAND', type: 'country', color: '#FFFFFF', size: 0.88, dotRadius: 0, level: 'country' },
  { lat: 1.35, lng: 103.81, name: 'SINGAPORE', type: 'country', color: '#FFFFFF', size: 0.8, dotRadius: 0, level: 'country' },
  { lat: 60.47, lng: 8.46, name: 'NORWAY', type: 'country', color: '#FFFFFF', size: 0.88, dotRadius: 0, level: 'country' },
  { lat: 39.07, lng: 21.82, name: 'GREECE', type: 'country', color: '#FFFFFF', size: 0.88, dotRadius: 0, level: 'country' },
  { lat: 38.96, lng: 35.24, name: 'TURKEY', type: 'country', color: '#FFFFFF', size: 0.88, dotRadius: 0, level: 'country' },
  { lat: 23.63, lng: -102.55, name: 'MEXICO', type: 'country', color: '#FFFFFF', size: 0.9, dotRadius: 0, level: 'country' },
  { lat: 35.86, lng: 104.19, name: 'CHINA', type: 'country', color: '#FFFFFF', size: 1.0, dotRadius: 0, level: 'country' },
  { lat: 35.90, lng: 127.76, name: 'SOUTH KOREA', type: 'country', color: '#FFFFFF', size: 0.88, dotRadius: 0, level: 'country' },
  { lat: 14.05, lng: 108.27, name: 'VIETNAM', type: 'country', color: '#FFFFFF', size: 0.88, dotRadius: 0, level: 'country' },
];

// 4. States & Regional Provinces - Revealed when zooming in
export const REGIONAL_STATES: GlobePlace[] = [
  // India States
  { lat: 19.45, lng: 76.10, name: 'Maharashtra', type: 'state', country: 'India', color: '#93C5FD', size: 0.72, dotRadius: 0.3, level: 'state' },
  { lat: 30.15, lng: 79.30, name: 'Uttarakhand', type: 'state', country: 'India', color: '#93C5FD', size: 0.72, dotRadius: 0.3, level: 'state' },
  { lat: 15.29, lng: 74.12, name: 'Goa', type: 'state', country: 'India', color: '#93C5FD', size: 0.65, dotRadius: 0.25, level: 'state' },
  { lat: 26.50, lng: 73.80, name: 'Rajasthan', type: 'state', country: 'India', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },
  { lat: 31.50, lng: 77.00, name: 'Himachal Pradesh', type: 'state', country: 'India', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },
  { lat: 10.50, lng: 76.40, name: 'Kerala', type: 'state', country: 'India', color: '#93C5FD', size: 0.7, dotRadius: 0.28, level: 'state' },
  { lat: 14.80, lng: 75.80, name: 'Karnataka', type: 'state', country: 'India', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },
  { lat: 28.60, lng: 77.20, name: 'Delhi NCR', type: 'state', country: 'India', color: '#E2E8F0', size: 0.72, dotRadius: 0.3, level: 'state' },
  { lat: 34.20, lng: 77.60, name: 'Ladakh', type: 'state', country: 'India', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },
  { lat: 11.12, lng: 78.65, name: 'Tamil Nadu', type: 'state', country: 'India', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },
  { lat: 23.20, lng: 88.00, name: 'West Bengal', type: 'state', country: 'India', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },
  { lat: 22.30, lng: 71.80, name: 'Gujarat', type: 'state', country: 'India', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },
  { lat: 26.84, lng: 80.94, name: 'Uttar Pradesh', type: 'state', country: 'India', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },
  { lat: 31.14, lng: 75.34, name: 'Punjab', type: 'state', country: 'India', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },
  { lat: 33.77, lng: 76.57, name: 'Jammu & Kashmir', type: 'state', country: 'India', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },

  // US States
  { lat: 36.77, lng: -119.41, name: 'California', type: 'state', country: 'USA', color: '#93C5FD', size: 0.72, dotRadius: 0.3, level: 'state' },
  { lat: 40.71, lng: -74.00, name: 'New York', type: 'state', country: 'USA', color: '#93C5FD', size: 0.72, dotRadius: 0.3, level: 'state' },
  { lat: 31.96, lng: -99.90, name: 'Texas', type: 'state', country: 'USA', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },

  // Europe / Global Provinces
  { lat: 48.84, lng: 2.37, name: 'Île-de-France', type: 'state', country: 'France', color: '#93C5FD', size: 0.72, dotRadius: 0.3, level: 'state' },
  { lat: 43.93, lng: 6.06, name: 'Provence-Alpes', type: 'state', country: 'France', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },
  { lat: 48.79, lng: 11.49, name: 'Bavaria', type: 'state', country: 'Germany', color: '#CBD5E1', size: 0.7, dotRadius: 0.28, level: 'state' },
  { lat: -8.40, lng: 115.18, name: 'Bali Province', type: 'state', country: 'Indonesia', color: '#93C5FD', size: 0.72, dotRadius: 0.3, level: 'state' },
];

// 5. Cities & Particular Area Names - Visible as you zoom in, all the way till the last point of zoom (Polarsteps style)
export const WORLD_CITIES: GlobePlace[] = [
  // --- UTTARAKHAND / HIMALAYAN LOCAL AREAS (Visible on Deep Zoom to the last point!) ---
  { lat: 30.7346, lng: 79.0669, name: 'Kedarnath', type: 'city', country: 'India', state: 'Uttarakhand', color: '#00C6FF', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 30.6272, lng: 79.0520, name: 'Gaurikund', type: 'city', country: 'India', state: 'Uttarakhand', color: '#67E8F9', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 30.6300, lng: 78.9800, name: 'Sonprayag', type: 'city', country: 'India', state: 'Uttarakhand', color: '#67E8F9', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 30.5229, lng: 79.0768, name: 'Guptkashi', type: 'city', country: 'India', state: 'Uttarakhand', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 30.2844, lng: 78.9811, name: 'Rudraprayag', type: 'city', country: 'India', state: 'Uttarakhand', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 30.7433, lng: 79.4938, name: 'Badrinath', type: 'city', country: 'India', state: 'Uttarakhand', color: '#67E8F9', size: 0.62, dotRadius: 0.25, level: 'regional' },
  { lat: 30.5564, lng: 79.5664, name: 'Joshimath', type: 'city', country: 'India', state: 'Uttarakhand', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 30.0869, lng: 78.2676, name: 'Rishikesh', type: 'city', country: 'India', state: 'Uttarakhand', color: '#67E8F9', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 29.9457, lng: 78.1642, name: 'Haridwar', type: 'city', country: 'India', state: 'Uttarakhand', color: '#E0F2FE', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 30.3165, lng: 78.0322, name: 'Dehradun', type: 'city', country: 'India', state: 'Uttarakhand', color: '#E0F2FE', size: 0.68, dotRadius: 0.28, level: 'major' },
  { lat: 30.4598, lng: 78.0644, name: 'Mussoorie', type: 'city', country: 'India', state: 'Uttarakhand', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 29.3919, lng: 79.4542, name: 'Nainital', type: 'city', country: 'India', state: 'Uttarakhand', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },

  // --- MAHARASHTRA / WESTERN INDIA LOCAL AREAS ---
  { lat: 18.5204, lng: 73.8567, name: 'Pune', type: 'city', country: 'India', state: 'Maharashtra', color: '#00FF88', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 19.0760, lng: 72.8777, name: 'Mumbai', type: 'city', country: 'India', state: 'Maharashtra', color: '#E0F2FE', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 18.7557, lng: 73.4091, name: 'Lonavala', type: 'city', country: 'India', state: 'Maharashtra', color: '#67E8F9', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 18.7614, lng: 73.3756, name: 'Khandala', type: 'city', country: 'India', state: 'Maharashtra', color: '#BAE6FD', size: 0.56, dotRadius: 0.20, level: 'local' },
  { lat: 17.9237, lng: 73.6586, name: 'Mahabaleshwar', type: 'city', country: 'India', state: 'Maharashtra', color: '#67E8F9', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 18.6414, lng: 72.8722, name: 'Alibaug', type: 'city', country: 'India', state: 'Maharashtra', color: '#BAE6FD', size: 0.56, dotRadius: 0.20, level: 'local' },
  { lat: 18.4093, lng: 73.5074, name: 'Lavasa', type: 'city', country: 'India', state: 'Maharashtra', color: '#BAE6FD', size: 0.56, dotRadius: 0.20, level: 'local' },
  { lat: 19.9975, lng: 73.7898, name: 'Nashik', type: 'city', country: 'India', state: 'Maharashtra', color: '#E0F2FE', size: 0.62, dotRadius: 0.25, level: 'regional' },
  { lat: 19.7645, lng: 74.4762, name: 'Shirdi', type: 'city', country: 'India', state: 'Maharashtra', color: '#67E8F9', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 16.7050, lng: 74.2433, name: 'Kolhapur', type: 'city', country: 'India', state: 'Maharashtra', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 15.4909, lng: 73.8278, name: 'Panaji (Goa)', type: 'city', country: 'India', state: 'Goa', color: '#67E8F9', size: 0.68, dotRadius: 0.28, level: 'regional' },

  // --- MAJOR INDIAN CITIES & HUBS ---
  { lat: 28.6139, lng: 77.2090, name: 'New Delhi', type: 'city', country: 'India', state: 'Delhi NCR', color: '#E0F2FE', size: 0.75, dotRadius: 0.32, level: 'major' },
  { lat: 27.1767, lng: 78.0081, name: 'Agra', type: 'city', country: 'India', state: 'Uttar Pradesh', color: '#E0F2FE', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 26.9124, lng: 75.7873, name: 'Jaipur', type: 'city', country: 'India', state: 'Rajasthan', color: '#E0F2FE', size: 0.68, dotRadius: 0.28, level: 'major' },
  { lat: 24.5854, lng: 73.7125, name: 'Udaipur', type: 'city', country: 'India', state: 'Rajasthan', color: '#67E8F9', size: 0.62, dotRadius: 0.24, level: 'regional' },
  { lat: 26.2389, lng: 73.0243, name: 'Jodhpur', type: 'city', country: 'India', state: 'Rajasthan', color: '#BAE6FD', size: 0.60, dotRadius: 0.24, level: 'regional' },
  { lat: 25.3176, lng: 82.9739, name: 'Varanasi', type: 'city', country: 'India', state: 'Uttar Pradesh', color: '#E0F2FE', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 31.1048, lng: 77.1734, name: 'Shimla', type: 'city', country: 'India', state: 'Himachal Pradesh', color: '#E0F2FE', size: 0.62, dotRadius: 0.25, level: 'regional' },
  { lat: 32.2432, lng: 77.1892, name: 'Manali', type: 'city', country: 'India', state: 'Himachal Pradesh', color: '#67E8F9', size: 0.62, dotRadius: 0.25, level: 'regional' },
  { lat: 34.1526, lng: 77.5771, name: 'Leh', type: 'city', country: 'India', state: 'Ladakh', color: '#67E8F9', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 34.0837, lng: 74.7973, name: 'Srinagar', type: 'city', country: 'India', state: 'Jammu & Kashmir', color: '#E0F2FE', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 12.9716, lng: 77.5946, name: 'Bengaluru', type: 'city', country: 'India', state: 'Karnataka', color: '#E0F2FE', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 12.2958, lng: 76.6394, name: 'Mysuru', type: 'city', country: 'India', state: 'Karnataka', color: '#BAE6FD', size: 0.60, dotRadius: 0.24, level: 'local' },
  { lat: 13.0827, lng: 80.2707, name: 'Chennai', type: 'city', country: 'India', state: 'Tamil Nadu', color: '#E0F2FE', size: 0.70, dotRadius: 0.30, level: 'major' },
  { lat: 17.3850, lng: 78.4867, name: 'Hyderabad', type: 'city', country: 'India', state: 'Telangana', color: '#E0F2FE', size: 0.70, dotRadius: 0.30, level: 'major' },
  { lat: 9.9312, lng: 76.2673, name: 'Kochi', type: 'city', country: 'India', state: 'Kerala', color: '#67E8F9', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 10.0889, lng: 77.0595, name: 'Munnar', type: 'city', country: 'India', state: 'Kerala', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 23.0225, lng: 72.5714, name: 'Ahmedabad', type: 'city', country: 'India', state: 'Gujarat', color: '#E0F2FE', size: 0.68, dotRadius: 0.28, level: 'major' },
  { lat: 22.5726, lng: 88.3639, name: 'Kolkata', type: 'city', country: 'India', state: 'West Bengal', color: '#E0F2FE', size: 0.70, dotRadius: 0.30, level: 'major' },

  // --- FRANCE & EUROPE AREAS ---
  { lat: 48.8566, lng: 2.3522, name: 'Paris', type: 'city', country: 'France', state: 'Île-de-France', color: '#00C6FF', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 48.8049, lng: 2.1204, name: 'Versailles', type: 'city', country: 'France', state: 'Île-de-France', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 43.7102, lng: 7.2620, name: 'Nice', type: 'city', country: 'France', state: 'Provence-Alpes', color: '#67E8F9', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 43.5528, lng: 7.0174, name: 'Cannes', type: 'city', country: 'France', state: 'Provence-Alpes', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 45.9237, lng: 6.8694, name: 'Chamonix', type: 'city', country: 'France', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 45.7640, lng: 4.8357, name: 'Lyon', type: 'city', country: 'France', color: '#E0F2FE', size: 0.65, dotRadius: 0.26, level: 'regional' },

  // --- ICELAND AREAS ---
  { lat: 64.1466, lng: -21.9426, name: 'Reykjavik', type: 'city', country: 'Iceland', color: '#00C6FF', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 63.4186, lng: -19.0060, name: 'Vík í Mýrdal', type: 'city', country: 'Iceland', color: '#67E8F9', size: 0.60, dotRadius: 0.24, level: 'regional' },
  { lat: 65.6835, lng: -18.1105, name: 'Akureyri', type: 'city', country: 'Iceland', color: '#E0F2FE', size: 0.62, dotRadius: 0.25, level: 'regional' },
  { lat: 64.2497, lng: -15.2020, name: 'Höfn', type: 'city', country: 'Iceland', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 64.9238, lng: -23.3100, name: 'Kirkjufell', type: 'city', country: 'Iceland', color: '#67E8F9', size: 0.58, dotRadius: 0.22, level: 'local' },

  // --- UAE AREAS ---
  { lat: 25.2048, lng: 55.2708, name: 'Dubai', type: 'city', country: 'UAE', color: '#00C6FF', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 24.4539, lng: 54.3773, name: 'Abu Dhabi', type: 'city', country: 'UAE', color: '#E0F2FE', size: 0.68, dotRadius: 0.28, level: 'major' },
  { lat: 25.1124, lng: 55.1390, name: 'Palm Jumeirah', type: 'city', country: 'UAE', color: '#67E8F9', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 24.8050, lng: 56.1280, name: 'Hatta', type: 'city', country: 'UAE', color: '#BAE6FD', size: 0.56, dotRadius: 0.20, level: 'local' },

  // --- THAILAND & BALI AREAS ---
  { lat: 13.7563, lng: 100.5018, name: 'Bangkok', type: 'city', country: 'Thailand', color: '#00C6FF', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 7.8804, lng: 98.3923, name: 'Phuket', type: 'city', country: 'Thailand', color: '#67E8F9', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 7.7407, lng: 98.7784, name: 'Phi Phi Islands', type: 'city', country: 'Thailand', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: -8.6705, lng: 115.2126, name: 'Denpasar', type: 'city', country: 'Indonesia', state: 'Bali', color: '#00C6FF', size: 0.68, dotRadius: 0.28, level: 'major' },
  { lat: -8.5069, lng: 115.2625, name: 'Ubud', type: 'city', country: 'Indonesia', state: 'Bali', color: '#67E8F9', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: -8.8291, lng: 115.0849, name: 'Uluwatu', type: 'city', country: 'Indonesia', state: 'Bali', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: -8.6913, lng: 115.1682, name: 'Seminyak', type: 'city', country: 'Indonesia', state: 'Bali', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },

  // --- JAPAN & SWITZERLAND & AUSTRALIA ---
  { lat: 35.6762, lng: 139.6503, name: 'Tokyo', type: 'city', country: 'Japan', color: '#00C6FF', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 35.0116, lng: 135.7681, name: 'Kyoto', type: 'city', country: 'Japan', color: '#67E8F9', size: 0.68, dotRadius: 0.28, level: 'major' },
  { lat: 34.6937, lng: 135.5023, name: 'Osaka', type: 'city', country: 'Japan', color: '#67E8F9', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 35.3606, lng: 138.7274, name: 'Mount Fuji', type: 'city', country: 'Japan', color: '#BAE6FD', size: 0.60, dotRadius: 0.24, level: 'local' },
  { lat: 46.5197, lng: 7.9626, name: 'Interlaken', type: 'city', country: 'Switzerland', color: '#67E8F9', size: 0.62, dotRadius: 0.24, level: 'regional' },
  { lat: 45.9765, lng: 7.7491, name: 'Zermatt', type: 'city', country: 'Switzerland', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: 47.3769, lng: 8.5417, name: 'Zurich', type: 'city', country: 'Switzerland', color: '#E0F2FE', size: 0.68, dotRadius: 0.28, level: 'major' },
  { lat: 46.2044, lng: 6.1432, name: 'Geneva', type: 'city', country: 'Switzerland', color: '#67E8F9', size: 0.62, dotRadius: 0.24, level: 'regional' },
  { lat: -33.8688, lng: 151.2093, name: 'Sydney', type: 'city', country: 'Australia', state: 'New South Wales', color: '#00C6FF', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: -33.8915, lng: 151.2767, name: 'Bondi Beach', type: 'city', country: 'Australia', state: 'New South Wales', color: '#BAE6FD', size: 0.58, dotRadius: 0.22, level: 'local' },
  { lat: -37.8136, lng: 144.9631, name: 'Melbourne', type: 'city', country: 'Australia', state: 'Victoria', color: '#E0F2FE', size: 0.70, dotRadius: 0.30, level: 'major' },
  { lat: -16.9186, lng: 145.7781, name: 'Cairns', type: 'city', country: 'Australia', color: '#67E8F9', size: 0.62, dotRadius: 0.24, level: 'regional' },

  // --- UK, EUROPE & AMERICAS ---
  { lat: 51.5074, lng: -0.1278, name: 'London', type: 'city', country: 'United Kingdom', color: '#E0F2FE', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 55.9533, lng: -3.1883, name: 'Edinburgh', type: 'city', country: 'United Kingdom', color: '#67E8F9', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 41.9028, lng: 12.4964, name: 'Rome', type: 'city', country: 'Italy', color: '#E0F2FE', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 43.7696, lng: 11.2558, name: 'Florence', type: 'city', country: 'Italy', color: '#67E8F9', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 45.4408, lng: 12.3155, name: 'Venice', type: 'city', country: 'Italy', color: '#67E8F9', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 41.3879, lng: 2.1699, name: 'Barcelona', type: 'city', country: 'Spain', color: '#E0F2FE', size: 0.70, dotRadius: 0.30, level: 'major' },
  { lat: 40.4168, lng: -3.7038, name: 'Madrid', type: 'city', country: 'Spain', color: '#E0F2FE', size: 0.70, dotRadius: 0.30, level: 'major' },
  { lat: 52.3676, lng: 4.9041, name: 'Amsterdam', type: 'city', country: 'Netherlands', color: '#E0F2FE', size: 0.70, dotRadius: 0.30, level: 'major' },
  { lat: 52.5200, lng: 13.4050, name: 'Berlin', type: 'city', country: 'Germany', color: '#E0F2FE', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 48.1351, lng: 11.5820, name: 'Munich', type: 'city', country: 'Germany', color: '#67E8F9', size: 0.68, dotRadius: 0.28, level: 'major' },
  { lat: 40.7128, lng: -74.0060, name: 'New York', type: 'city', country: 'USA', state: 'New York', color: '#E0F2FE', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 37.7749, lng: -122.4194, name: 'San Francisco', type: 'city', country: 'USA', state: 'California', color: '#E0F2FE', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 34.0522, lng: -118.2437, name: 'Los Angeles', type: 'city', country: 'USA', state: 'California', color: '#E0F2FE', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 36.1699, lng: -115.1398, name: 'Las Vegas', type: 'city', country: 'USA', state: 'Nevada', color: '#67E8F9', size: 0.65, dotRadius: 0.26, level: 'regional' },
  { lat: 25.7617, lng: -80.1918, name: 'Miami', type: 'city', country: 'USA', state: 'Florida', color: '#E0F2FE', size: 0.68, dotRadius: 0.28, level: 'major' },
  { lat: 1.3521, lng: 103.8198, name: 'Singapore', type: 'city', country: 'Singapore', color: '#00C6FF', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 37.5665, lng: 126.9780, name: 'Seoul', type: 'city', country: 'South Korea', color: '#00C6FF', size: 0.72, dotRadius: 0.32, level: 'major' },
  { lat: 36.4618, lng: 25.3753, name: 'Oia (Santorini)', type: 'city', country: 'Greece', color: '#67E8F9', size: 0.62, dotRadius: 0.24, level: 'local' },
];

export const FLIGHT_ARCS = [
  { startLat: 18.52, startLng: 73.85, endLat: 30.73, endLng: 79.06, color: ['#00C6FF', '#0072FF'], name: 'Pune → Kedarnath', main: true },
  { startLat: 18.52, startLng: 73.85, endLat: 25.20, endLng: 55.27, color: ['rgba(0, 198, 255, 0.7)', 'rgba(0, 114, 255, 0.4)'], name: 'Pune → Dubai' },
  { startLat: 25.20, startLng: 55.27, endLat: 46.52, endLng: 2.20, color: ['rgba(0, 198, 255, 0.7)', 'rgba(0, 114, 255, 0.4)'], name: 'Dubai → France' },
  { startLat: 46.52, startLng: 2.20, endLat: 64.96, endLng: -19.02, color: ['rgba(0, 198, 255, 0.7)', 'rgba(0, 114, 255, 0.4)'], name: 'France → Iceland' },
  { startLat: 18.52, startLng: 73.85, endLat: 13.75, endLng: 100.50, color: ['rgba(0, 198, 255, 0.7)', 'rgba(0, 114, 255, 0.4)'], name: 'Pune → Thailand' },
  { startLat: 13.75, startLng: 100.50, endLat: -8.34, endLng: 115.09, color: ['rgba(0, 198, 255, 0.7)', 'rgba(0, 114, 255, 0.4)'], name: 'Thailand → Bali' },
  { startLat: -8.34, startLng: 115.09, endLat: -25.27, endLng: 133.77, color: ['rgba(0, 198, 255, 0.7)', 'rgba(0, 114, 255, 0.4)'], name: 'Bali → Australia' },
];
