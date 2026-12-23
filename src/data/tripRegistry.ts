import { TripExpenseItem } from '../types/tripExpense'
import { DESTINATION_COVERS } from '../lib/destinationCovers'

export interface TripStopItem {
  name: string
  lat: number
  lng: number
  day: number
  km: number
  image?: string
}

export const KEDARNATH_STOPS: TripStopItem[] = [
  { name: 'Pune', lat: 18.5204, lng: 73.8567, day: 1, km: 0, image: 'https://images.unsplash.com/photo-1570168007204-dfb528c6958f?w=600&q=80' },
  { name: 'Haridwar', lat: 29.9457, lng: 78.1642, day: 2, km: 1450, image: 'https://images.unsplash.com/photo-1561361513-2d000a50f0dc?w=600&q=80' },
  { name: 'Guptkashi', lat: 30.5235, lng: 79.0806, day: 3, km: 1680, image: 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=600&q=80' },
  { name: 'Kedarnath Temple', lat: 30.7346, lng: 79.0669, day: 4, km: 1740, image: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?w=600&q=80' },
]

export interface TripRegistryItem {
  id: string
  status?: 'Completed' | 'Ongoing'
  title: string
  destination: string
  stateOrRegion: string
  country: string
  flag: string
  isInternational: boolean
  route: string
  days: number
  totalDistanceKm: number
  totalBudgetInr: number
  localCurrency: string // e.g. 'INR', 'JPY', 'AED', 'EUR', 'CHF'
  localCurrencySymbol: string
  localBudget?: number
  coverImage: string
  pace: string
  description: string
  tags: string[]
  coordinates: {
    lat: number
    lng: number
  }
  stops?: TripStopItem[]
  elevation: string
  startDate: string
  endDate: string
  itineraryWeather: {
    day: number
    route: string
    temp: string
    cond: string
    wear: string
  }[]
  defaultExpenses: TripExpenseItem[]
}

export const TRIP_REGISTRY: Record<string, TripRegistryItem> = {
  // DOMESTIC TRIPS (INDIA)
  kedarnath: {
    id: 'kedarnath',
    title: 'Kedarnath Yatra',
    destination: 'Kedarnath Temple, Garhwal Himalayas',
    stateOrRegion: 'Uttarakhand',
    country: 'India',
    flag: '🇮🇳',
    isInternational: false,
    route: 'Pune → Haridwar → Guptkashi → Kedarnath',
    days: 5,
    totalDistanceKm: 1740,
    totalBudgetInr: 24000,
    localCurrency: 'INR',
    localCurrencySymbol: '₹',
    coverImage: DESTINATION_COVERS.kedarnath,
    pace: 'Relaxed (4-6h/day)',
    description: 'Pune (18.52, 73.85) → Kedarnath (30.73, 79.06) • 1,740 km • Budget ₹24k • Pure Domestic INR (₹)',
    tags: ['Spiritual', 'Trekking', 'Himalayas', 'Domestic India'],
    coordinates: { lat: 30.7346, lng: 79.0669 },
    stops: KEDARNATH_STOPS,
    elevation: '3,583m (11,755 ft)',
    startDate: '2026-11-02',
    endDate: '2026-11-06',
    itineraryWeather: [
      { day: 1, route: 'Pune → Haridwar', temp: '28° / 16°C', cond: '☀️ Sunny & Pleasant', wear: 'Light travel jacket' },
      { day: 2, route: 'Haridwar → Guptkashi', temp: '19° / 9°C', cond: '⛅ Partly Cloudy', wear: 'Fleece layer' },
      { day: 3, route: 'Guptkashi → Gaurikund', temp: '13° / 4°C', cond: '🌤️ Crisp Breeze', wear: 'Thermals & boots' },
      { day: 4, route: 'Gaurikund → Kedarnath Temple (Summit)', temp: '6° / -3°C', cond: '❄️ Freezing Night', wear: 'Heavy down jacket' },
      { day: 5, route: 'Kedarnath → Haridwar (Descent)', temp: '11° / 2°C', cond: '🌤️ Clear Morning', wear: 'Layered fleece' },
    ],
    defaultExpenses: [
      { id: 'exp-1', title: 'Pune to Haridwar AC Train Tickets (2 Pax)', amount: 4800, category: 'transport', date: 'Day 1 • 2026-11-02', dayNumber: 1, paymentMethod: 'Card', createdAt: 1729240000000 },
      { id: 'exp-2', title: 'Haridwar to Guptkashi Shared Bolero Taxi', amount: 2400, category: 'transport', date: 'Day 2 • 2026-11-03', dayNumber: 2, paymentMethod: 'Cash', createdAt: 1729326400000 },
      { id: 'exp-3', title: 'Haridwar Riverside Hotel (1 Night)', amount: 2200, category: 'stay', date: 'Day 1 • 2026-11-02', dayNumber: 1, paymentMethod: 'UPI', createdAt: 1729250000000 },
      { id: 'exp-4', title: 'GMVN Kedarnath Base Cottage & Camps (2 Nights)', amount: 3200, category: 'stay', date: 'Day 3-4 • 2026-11-04', dayNumber: 3, paymentMethod: 'Card', createdAt: 1729420000000 },
      { id: 'exp-5', title: 'Garhwali Thalis & Local Meals (Days 1–3)', amount: 2100, category: 'food', date: 'Day 1–3 • 2026-11-03', dayNumber: 2, paymentMethod: 'UPI', createdAt: 1729350000000 },
      { id: 'exp-6', title: 'High-Altitude Ginger Tea & Trek Rations', amount: 1500, category: 'food', date: 'Day 4 • 2026-11-05', dayNumber: 4, paymentMethod: 'Cash', createdAt: 1729450000000 },
      { id: 'exp-7', title: 'Kedarnath Temple Special Rudrabhishek Pooja', amount: 1100, category: 'activities', date: 'Day 4 • 2026-11-05', dayNumber: 4, paymentMethod: 'UPI', createdAt: 1729470000000 },
      { id: 'exp-8', title: 'Trek Walking Poles & Rain Ponchos Rental', amount: 1150, category: 'activities', date: 'Day 3 • 2026-11-04', dayNumber: 3, paymentMethod: 'Cash', createdAt: 1729390000000 },
    ]
  },
  ladakh: {
    id: 'ladakh',
    title: 'Ladakh High Pass Odyssey',
    destination: 'Leh, Nubra Valley & Pangong Tso',
    stateOrRegion: 'Ladakh',
    country: 'India',
    flag: '🇮🇳',
    isInternational: false,
    route: 'Manali → Rohtang → Leh → Khardung La → Pangong',
    days: 7,
    totalDistanceKm: 760,
    totalBudgetInr: 38000,
    localCurrency: 'INR',
    localCurrencySymbol: '₹',
    coverImage: DESTINATION_COVERS.ladakh,
    pace: 'Moderate Adventure (5-7h/day)',
    description: 'Manali (32.24, 77.18) → Leh → Pangong Tso (33.75, 78.66) • 760 km • Budget ₹38k • Pure Domestic INR (₹)',
    tags: ['Motorcycle', 'High Altitude', 'Mountains', 'Domestic India'],
    coordinates: { lat: 34.1526, lng: 77.5771 },
    stops: [
      { name: 'Manali', lat: 32.2432, lng: 77.1892, day: 1, km: 0, image: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?w=600&q=80' },
      { name: 'Jispa', lat: 32.6391, lng: 77.1869, day: 1, km: 140, image: 'https://images.unsplash.com/photo-1544735716-392fe2489ffa?w=600&q=80' },
      { name: 'Leh', lat: 34.1526, lng: 77.5771, day: 2, km: 475, image: 'https://images.unsplash.com/photo-1506197603052-3cc9c3a201bd?w=600&q=80' },
      { name: 'Khardung La', lat: 34.2787, lng: 77.6047, day: 4, km: 515, image: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=600&q=80' },
      { name: 'Nubra Valley', lat: 34.5539, lng: 77.5608, day: 4, km: 600, image: 'https://images.unsplash.com/photo-1585506942812-e72b29cef752?w=600&q=80' },
      { name: 'Pangong Tso', lat: 33.7595, lng: 78.6674, day: 5, km: 760, image: 'https://images.unsplash.com/photo-1589308078059-be1415eab4c3?w=600&q=80' },
    ],
    elevation: '3,500m (11,480 ft)',
    startDate: '2026-06-02',
    endDate: '2026-06-08',
    itineraryWeather: [
      { day: 1, route: 'Manali → Jispa', temp: '16° / 5°C', cond: '🌤️ Crisp mountain sun', wear: 'Windbreaker jacket' },
      { day: 2, route: 'Jispa → Sarchu → Leh', temp: '12° / -1°C', cond: '💨 High altitude winds', wear: 'Thermal base layer' },
      { day: 3, route: 'Leh Acclimatization & Shanti Stupa', temp: '15° / 2°C', cond: '☀️ Bright UV sunlight', wear: 'UV sunglasses & fleece' },
      { day: 4, route: 'Leh → Khardung La → Nubra', temp: '4° / -6°C', cond: '❄️ Sub-zero pass', wear: 'Down jacket & gloves' },
      { day: 5, route: 'Nubra Valley → Pangong Tso', temp: '8° / -4°C', cond: '⛅ Chilly lake breeze', wear: 'Thermal pants & parka' },
      { day: 6, route: 'Pangong → Chang La → Leh', temp: '10° / -2°C', cond: '🌤️ Cold morning', wear: 'Layered fleece' },
      { day: 7, route: 'Leh Departure to Delhi/Pune', temp: '17° / 4°C', cond: '☀️ Clear sky', wear: 'Travel jacket' },
    ],
    defaultExpenses: [
      { id: 'exp-l1', title: 'Royal Enfield Himalayan Rental & Fuel (7 Days)', amount: 14500, category: 'transport', date: 'Day 1 • 2026-09-02', dayNumber: 1, paymentMethod: 'UPI', createdAt: 1729000000000 },
      { id: 'exp-l2', title: 'Leh Heritage Guesthouse & Nubra Deluxe Tent', amount: 11200, category: 'stay', date: 'Day 2-5 • 2026-09-04', dayNumber: 2, paymentMethod: 'Card', createdAt: 1729100000000 },
      { id: 'exp-l3', title: 'Tibetan Kitchen, Thukpa & Momos', amount: 4800, category: 'food', date: 'Day 1-7 • 2026-09-05', dayNumber: 3, paymentMethod: 'Cash', createdAt: 1729200000000 },
      { id: 'exp-l4', title: 'Inner Line Permit & Wildlife Environmental Fee', amount: 1800, category: 'activities', date: 'Day 2 • 2026-09-03', dayNumber: 2, paymentMethod: 'UPI', createdAt: 1729150000000 },
      { id: 'exp-l5', title: 'Oxygen Canisters & High Altitude Pharmacy', amount: 1200, category: 'other', date: 'Day 1 • 2026-09-02', dayNumber: 1, paymentMethod: 'Cash', createdAt: 1729050000000 },
    ]
  },
  goa: {
    id: 'goa',
    title: 'Goa Coastal Monsoon Trail',
    destination: 'Panaji, Anjuna & Palolem',
    stateOrRegion: 'Goa',
    country: 'India',
    flag: '🇮🇳',
    isInternational: false,
    route: 'Pune → Belgaum → Panaji → Palolem',
    days: 4,
    totalDistanceKm: 560,
    totalBudgetInr: 16500,
    localCurrency: 'INR',
    localCurrencySymbol: '₹',
    coverImage: DESTINATION_COVERS.goa,
    pace: 'Chilled Beach (3-4h/day)',
    description: 'Pune (18.52, 73.85) → Panaji → Palolem (15.01, 74.02) • 560 km • Budget ₹16.5k • Pure Domestic INR (₹)',
    tags: ['Beach', 'Seafood', 'Heritage', 'Domestic India'],
    coordinates: { lat: 15.2993, lng: 74.1240 },
    stops: [
      { name: 'Pune', lat: 18.5204, lng: 73.8567, day: 1, km: 0, image: 'https://images.unsplash.com/photo-1570168007204-dfb528c6958f?w=600&q=80' },
      { name: 'Belgaum', lat: 15.8497, lng: 74.4977, day: 1, km: 340, image: 'https://images.unsplash.com/photo-1501785888041-af3ef285b470?w=600&q=80' },
      { name: 'Panaji & Fontainhas', lat: 15.4909, lng: 73.8278, day: 2, km: 465, image: 'https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?w=600&q=80' },
      { name: 'Anjuna Beach', lat: 15.5736, lng: 73.7407, day: 2, km: 485, image: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=600&q=80' },
      { name: 'Palolem Beach', lat: 15.0100, lng: 74.0232, day: 3, km: 560, image: 'https://images.unsplash.com/photo-1544550581-5f7ceaf7f992?w=600&q=80' },
    ],
    elevation: '10m (33 ft)',
    startDate: '2026-11-10',
    endDate: '2026-11-13',
    itineraryWeather: [
      { day: 1, route: 'Pune → Panaji', temp: '30° / 24°C', cond: '⛅ Tropical warm', wear: 'Cotton tee & shorts' },
      { day: 2, route: 'Fontainhas Heritage Walk & Anjuna', temp: '29° / 25°C', cond: '🌦️ Light sea drizzle', wear: 'Quick-dry clothes' },
      { day: 3, route: 'Palolem Beach & Kayaking', temp: '31° / 24°C', cond: '☀️ Golden sunset', wear: 'Beachwear & flip-flops' },
      { day: 4, route: 'Cabo de Rama Fort & Return', temp: '30° / 23°C', cond: '🌤️ Warm sea breeze', wear: 'Casual linen' },
    ],
    defaultExpenses: [
      { id: 'exp-g1', title: 'Self-drive Thar & Fuel (4 Days)', amount: 6200, category: 'transport', date: 'Day 1 • 2026-11-10', dayNumber: 1, paymentMethod: 'UPI', createdAt: 1729000000000 },
      { id: 'exp-g2', title: 'Palolem Beachfront Wooden Cottage (3 Nights)', amount: 5400, category: 'stay', date: 'Day 1 • 2026-11-10', dayNumber: 1, paymentMethod: 'Card', createdAt: 1729100000000 },
      { id: 'exp-g3', title: 'Goan Fish Curry Thali, Prawns & Shacks', amount: 3200, category: 'food', date: 'Day 1-4 • 2026-11-11', dayNumber: 2, paymentMethod: 'UPI', createdAt: 1729200000000 },
      { id: 'exp-g4', title: 'Palolem Sea Kayaking & Butterfly Beach Boat', amount: 1400, category: 'activities', date: 'Day 3 • 2026-11-12', dayNumber: 3, paymentMethod: 'Cash', createdAt: 1729300000000 },
    ]
  },

  // INTERNATIONAL TRIPS (OUT OF INDIA)
  tokyo: {
    id: 'tokyo',
    title: 'Autumn in Japan: Tokyo & Kyoto',
    destination: 'Tokyo, Mount Fuji & Kyoto',
    stateOrRegion: 'Kanto & Kansai',
    country: 'Japan',
    flag: '🇯🇵',
    isInternational: true,
    route: 'Mumbai/Delhi → Tokyo (Haneda) → Kyoto → Osaka',
    days: 8,
    totalDistanceKm: 6430,
    totalBudgetInr: 210000,
    localCurrency: 'JPY',
    localCurrencySymbol: '¥',
    localBudget: 380000,
    coverImage: DESTINATION_COVERS.tokyo,
    pace: 'Active City & Heritage (6-8h/day)',
    description: 'Delhi/Mumbai → Tokyo → Mt Fuji → Kyoto → Osaka • 6,430 km • Budget ₹2.1L • Shinkansen & Cultural (¥ JPY)',
    tags: ['International', 'Japan', 'High-Speed Rail', 'Foodie & Tech'],
    coordinates: { lat: 35.6762, lng: 139.6503 },
    stops: [
      { name: 'Tokyo (Shinjuku)', lat: 35.6895, lng: 139.6917, day: 1, km: 0, image: 'https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?w=600&q=80' },
      { name: 'Mount Fuji (Kawaguchiko)', lat: 35.5171, lng: 138.7518, day: 3, km: 115, image: 'https://images.unsplash.com/photo-1490806843957-31f4c9a91c65?w=600&q=80' },
      { name: 'Kyoto (Fushimi Inari)', lat: 34.9671, lng: 135.7727, day: 4, km: 495, image: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?w=600&q=80' },
      { name: 'Nara Park', lat: 34.6851, lng: 135.8430, day: 6, km: 540, image: 'https://images.unsplash.com/photo-1528360983277-13d401cdc186?w=600&q=80' },
      { name: 'Osaka (Dotonbori)', lat: 34.6687, lng: 135.5013, day: 7, km: 580, image: 'https://images.unsplash.com/photo-1590559899731-a382839e5549?w=600&q=80' },
    ],
    elevation: '40m (131 ft)',
    startDate: '2026-10-14',
    endDate: '2026-10-21',
    itineraryWeather: [
      { day: 1, route: 'Tokyo Arrival & Shinjuku Neon', temp: '17° / 9°C', cond: '🌤️ Crisp autumn', wear: 'Light overcoat & sneakers' },
      { day: 2, route: 'Senso-ji, Akihabara & TeamLab', temp: '16° / 8°C', cond: '☀️ Pleasant sun', wear: 'Comfortable walking layers' },
      { day: 3, route: 'Shinkansen to Kyoto (Fuji View)', temp: '15° / 7°C', cond: '⛅ Clear skies', wear: 'Smart casual jacket' },
      { day: 4, route: 'Fushimi Inari Torii & Arashiyama', temp: '14° / 6°C', cond: '🌤️ Morning mountain breeze', wear: 'Walking shoes & fleece' },
      { day: 5, route: 'Kinkaku-ji & Gion Geisha District', temp: '15° / 7°C', cond: '☀️ Autumn foliage', wear: 'Warm knitwear' },
      { day: 6, route: 'Nara Deer Park & Todai-ji Temple', temp: '16° / 7°C', cond: '🌤️ Mild afternoon', wear: 'Layered cardigan' },
      { day: 7, route: 'Osaka Dotonbori Street Food Feast', temp: '17° / 8°C', cond: '⛅ Cool evening', wear: 'Denim jacket' },
      { day: 8, route: 'Kansai Departure to Delhi/Mumbai', temp: '16° / 9°C', cond: '☀️ Clear flight day', wear: 'Travel comfort wear' },
    ],
    defaultExpenses: [
      { id: 'exp-t1', title: 'JR Tokaido Shinkansen Bullet Train Tokyo-Kyoto', amount: 15200, category: 'transport', date: 'Day 3 • 2026-11-06', dayNumber: 3, paymentMethod: 'Card', notes: 'SmartEX ticket (¥27,600 JPY ≈ ₹15,200 INR)', createdAt: 1729200000000 },
      { id: 'exp-t2', title: 'Kyoto Traditional Ryokan & Onsen with Kaiseki', amount: 47500, category: 'stay', date: 'Day 3-5 • 2026-11-07', dayNumber: 3, paymentMethod: 'Card', notes: '¥86,000 JPY ≈ ₹47,500 INR', createdAt: 1729300000000 },
      { id: 'exp-t3', title: 'Tokyo Shinjuku Yakitori, Ramen & Wagyu Dinner', amount: 14800, category: 'food', date: 'Day 1-4 • 2026-11-05', dayNumber: 2, paymentMethod: 'Card', notes: '¥26,800 JPY ≈ ₹14,800 INR', createdAt: 1729400000000 },
      { id: 'exp-t4', title: 'teamLab Borderless & Shibuya Sky Sunset Tickets', amount: 7200, category: 'activities', date: 'Day 2 • 2026-11-05', dayNumber: 2, paymentMethod: 'Card', notes: '¥13,000 JPY ≈ ₹7,200 INR', createdAt: 1729500000000 },
      { id: 'exp-t5', title: 'Suica Transit IC Card & Vending Machine Drinks', amount: 5500, category: 'transport', date: 'Day 1-5 • 2026-11-08', dayNumber: 1, paymentMethod: 'UPI', notes: 'Digital Suica recharge (¥10,000 JPY)', createdAt: 1729600000000 },
    ]
  },
  dubai: {
    id: 'dubai',
    title: 'Dubai & Abu Dhabi Oasis',
    destination: 'Dubai Marina, Burj Khalifa & Sheikh Zayed Mosque',
    stateOrRegion: 'Dubai & Abu Dhabi',
    country: 'United Arab Emirates',
    flag: '🇦🇪',
    isInternational: true,
    route: 'Pune/Mumbai → Dubai International (DXB) → Abu Dhabi',
    days: 5,
    totalDistanceKm: 2300,
    totalBudgetInr: 120000,
    localCurrency: 'AED',
    localCurrencySymbol: 'د.إ',
    localBudget: 5200,
    coverImage: DESTINATION_COVERS.dubai,
    pace: 'Luxury & Sightseeing (5-6h/day)',
    description: 'Mumbai → Dubai Marina → Burj Khalifa → Abu Dhabi • 2,300 km • Budget ₹1.2L • Desert & Skyline (د.إ AED)',
    tags: ['International', 'UAE', 'Skyline', 'Desert Safari & Shopping'],
    coordinates: { lat: 25.2048, lng: 55.2708 },
    stops: [
      { name: 'Dubai Marina', lat: 25.0805, lng: 55.1403, day: 1, km: 0, image: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?w=600&q=80' },
      { name: 'Burj Khalifa & Downtown', lat: 25.1972, lng: 55.2744, day: 2, km: 22, image: 'https://images.unsplash.com/photo-1518684079-3c830dcef090?w=600&q=80' },
      { name: 'Lahbab Desert Camp', lat: 24.9718, lng: 55.6611, day: 3, km: 82, image: 'https://images.unsplash.com/photo-1451337516015-6b6e9a44a8a3?w=600&q=80' },
      { name: 'Sheikh Zayed Mosque, Abu Dhabi', lat: 24.4128, lng: 54.4750, day: 4, km: 225, image: 'https://images.unsplash.com/photo-1512632578888-169bbbc64f33?w=600&q=80' },
      { name: 'Old Dubai Gold Souk', lat: 25.2712, lng: 55.2981, day: 5, km: 365, image: 'https://images.unsplash.com/photo-1526495124232-a04e1849168c?w=600&q=80' },
    ],
    elevation: '16m (52 ft)',
    startDate: '2025-12-04',
    endDate: '2025-12-08',
    itineraryWeather: [
      { day: 1, route: 'DXB Arrival & Dubai Marina Walk', temp: '32° / 23°C', cond: '☀️ Warm desert sun', wear: 'Breathable linen shirt' },
      { day: 2, route: 'Burj Khalifa (148th Fl) & Dubai Mall', temp: '31° / 22°C', cond: '☀️ Clear blue sky', wear: 'Smart casual mall wear' },
      { day: 3, route: 'Desert 4x4 Dune Bashing & BBQ Camp', temp: '28° / 18°C', cond: '🏜️ Cool desert night', wear: 'Windproof light jacket' },
      { day: 4, route: 'Day Trip to Sheikh Zayed Grand Mosque', temp: '33° / 22°C', cond: '☀️ Blazing sunshine', wear: 'Modest respectful clothing' },
      { day: 5, route: 'Old Dubai Gold Souk & Departure', temp: '32° / 23°C', cond: '☀️ Sunny breeze', wear: 'Comfortable daywear' },
    ],
    defaultExpenses: [
      { id: 'exp-d1', title: 'DXB Airport Private Taxi & Metro Gold Pass', amount: 8200, category: 'transport', date: 'Day 1 • 2026-12-04', dayNumber: 1, paymentMethod: 'Card', notes: '360 AED ≈ ₹8,200 INR', createdAt: 1729000000000 },
      { id: 'exp-d2', title: 'Dubai Marina 4-Star Waterfront Suite (4 Nights)', amount: 48000, category: 'stay', date: 'Day 1-4 • 2026-12-05', dayNumber: 1, paymentMethod: 'Card', notes: '2,100 AED ≈ ₹48,000 INR', createdAt: 1729100000000 },
      { id: 'exp-d3', title: 'Arabic Mandi, Shawarma & Marina Dining', amount: 14500, category: 'food', date: 'Day 1-5 • 2026-12-06', dayNumber: 2, paymentMethod: 'Card', notes: '635 AED ≈ ₹14,500 INR', createdAt: 1729200000000 },
      { id: 'exp-d4', title: 'Burj Khalifa Level 148 & VIP Desert Safari', amount: 18200, category: 'activities', date: 'Day 2-3 • 2026-12-06', dayNumber: 2, paymentMethod: 'Card', notes: '795 AED ≈ ₹18,200 INR', createdAt: 1729300000000 },
    ]
  },
  swiss: {
    id: 'swiss',
    title: 'Swiss Alps: Zermatt & Lauterbrunnen',
    destination: 'Interlaken, Zermatt & Lauterbrunnen Valley',
    stateOrRegion: 'Bernese Oberland & Valais',
    country: 'Switzerland',
    flag: '🇨🇭',
    isInternational: true,
    route: 'Mumbai → Zurich HB → Interlaken → Lauterbrunnen',
    days: 7,
    totalDistanceKm: 6940,
    totalBudgetInr: 430000,
    localCurrency: 'CHF',
    localCurrencySymbol: 'CHF',
    localBudget: 4500,
    coverImage: DESTINATION_COVERS.swiss,
    pace: 'Panoramic Alpine (5-7h/day)',
    description: 'Mumbai → Zurich → Lauterbrunnen → Zermatt • 6,940 km • Budget ₹4.3L • Alpine Glaciers (CHF)',
    tags: ['International', 'Switzerland', 'Glaciers', 'Alps & Scenic Trains'],
    coordinates: { lat: 46.5935, lng: 7.9079 },
    stops: [
      { name: 'Zurich HB', lat: 47.3779, lng: 8.5402, day: 1, km: 0, image: 'https://images.unsplash.com/photo-1515488764276-beab7607c1e6?w=600&q=80' },
      { name: 'Lauterbrunnen Valley', lat: 46.5935, lng: 7.9079, day: 1, km: 135, image: 'https://images.unsplash.com/photo-1530122037265-a5f1f91d3b99?w=600&q=80' },
      { name: 'Jungfraujoch Top of Europe', lat: 46.5475, lng: 7.9821, day: 2, km: 155, image: 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=600&q=80' },
      { name: 'Zermatt (Matterhorn)', lat: 46.0207, lng: 7.7491, day: 3, km: 280, image: 'https://images.unsplash.com/photo-1531366936337-7c912a4589a7?w=600&q=80' },
      { name: 'Grindelwald First', lat: 46.6596, lng: 8.0537, day: 6, km: 410, image: 'https://images.unsplash.com/photo-1527668752968-14dc70a27c95?w=600&q=80' },
    ],
    elevation: '1,608m (5,275 ft)',
    startDate: '2025-08-20',
    endDate: '2025-08-26',
    itineraryWeather: [
      { day: 1, route: 'Zurich to Lauterbrunnen Valley', temp: '16° / 7°C', cond: '⛅ Alpine fresh breeze', wear: 'Waterproof shell & fleece' },
      { day: 2, route: 'Jungfraujoch Top of Europe (3,454m)', temp: '-2° / -9°C', cond: '❄️ Glacial subzero', wear: 'Heavy thermal down jacket' },
      { day: 3, route: 'Zermatt & Gornergrat Matterhorn View', temp: '11° / 2°C', cond: '☀️ Crisp mountain sun', wear: 'UV sunglasses & hiking boots' },
      { day: 4, route: 'Lake Thun Panoramic Steamboat', temp: '18° / 9°C', cond: '🌤️ Mild lake breeze', wear: 'Cardigan & casual pants' },
      { day: 5, route: 'Schilthorn Piz Gloria 007 Summit', temp: '3° / -4°C', cond: '💨 Wind chill summit', wear: 'Windproof gloves & beanie' },
      { day: 6, route: 'Grindelwald First Cliff Walk', temp: '14° / 5°C', cond: '🌤️ Sunny alpine ridge', wear: 'Trekking shoes & fleece' },
      { day: 7, route: 'Interlaken to Zurich Airport', temp: '19° / 10°C', cond: '☀️ Pleasant valley', wear: 'Light travel jacket' },
    ],
    defaultExpenses: [
      { id: 'exp-s1', title: '8-Day Swiss Travel Pass Consecutive 1st Class', amount: 79000, category: 'transport', date: 'Day 1 • 2026-08-20', dayNumber: 1, paymentMethod: 'Card', notes: '820 CHF ≈ ₹79,000 INR', createdAt: 1729000000000 },
      { id: 'exp-s2', title: 'Lauterbrunnen Alpine Wooden Chalet (6 Nights)', amount: 165000, category: 'stay', date: 'Day 1-6 • 2026-08-21', dayNumber: 1, paymentMethod: 'Card', notes: '1,720 CHF ≈ ₹165,000 INR', createdAt: 1729100000000 },
      { id: 'exp-s3', title: 'Swiss Cheese Fondue, Rösti & Alpine Breakfasts', amount: 38000, category: 'food', date: 'Day 1-7 • 2026-08-22', dayNumber: 2, paymentMethod: 'Card', notes: '395 CHF ≈ ₹38,000 INR', createdAt: 1729200000000 },
      { id: 'exp-s4', title: 'Jungfraujoch Top of Europe Cogwheel Mountain Pass', amount: 26000, category: 'activities', date: 'Day 2 • 2026-08-21', dayNumber: 2, paymentMethod: 'Card', notes: '270 CHF ≈ ₹26,000 INR', createdAt: 1729300000000 },
    ]
  },
  amalfi: {
    id: 'amalfi',
    title: 'Dreamy Amalfi Coast & Capri',
    destination: 'Positano, Amalfi & Capri Island',
    stateOrRegion: 'Campania',
    country: 'Italy',
    flag: '🇮🇹',
    isInternational: true,
    route: 'Delhi → Rome FCO → Naples Centrale → Positano',
    days: 6,
    totalDistanceKm: 6255,
    totalBudgetInr: 290000,
    localCurrency: 'EUR',
    localCurrencySymbol: '€',
    localBudget: 3200,
    coverImage: DESTINATION_COVERS.amalfi,
    pace: 'Mediterranean Coastal (4-6h/day)',
    description: 'Delhi → Rome → Naples → Positano → Capri • 6,255 km • Budget ₹2.9L • Coastal Islands (€ EUR)',
    tags: ['International', 'Italy', 'Mediterranean', 'Coastline & Wine'],
    coordinates: { lat: 40.6340, lng: 14.6027 },
    stops: [
      { name: 'Naples Centrale', lat: 40.8522, lng: 14.2729, day: 1, km: 0, image: 'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?w=600&q=80' },
      { name: 'Positano', lat: 40.6281, lng: 14.4850, day: 1, km: 58, image: 'https://images.unsplash.com/photo-1533105079780-92b9be482077?w=600&q=80' },
      { name: 'Capri Island', lat: 40.5532, lng: 14.2222, day: 2, km: 82, image: 'https://images.unsplash.com/photo-1534113414509-0eec2bfb493f?w=600&q=80' },
      { name: 'Ravello', lat: 40.6489, lng: 14.6129, day: 4, km: 112, image: 'https://images.unsplash.com/photo-1515859005217-8a1f08870f59?w=600&q=80' },
      { name: 'Amalfi Duomo', lat: 40.6340, lng: 14.6027, day: 5, km: 120, image: 'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?w=600&q=80' },
    ],
    elevation: '15m (49 ft)',
    startDate: '2024-06-12',
    endDate: '2024-06-17',
    itineraryWeather: [
      { day: 1, route: 'Naples to Positano Cliffside Drive', temp: '27° / 19°C', cond: '☀️ Mediterranean sun', wear: 'Linen shirt & sunglasses' },
      { day: 2, route: 'Private Boat Day to Capri & Blue Grotto', temp: '28° / 20°C', cond: '🌊 Warm turquoise sea', wear: 'Swimwear & boat shoes' },
      { day: 3, route: 'Path of the Gods Cliff Walk', temp: '25° / 17°C', cond: '🌤️ Scenic coastal trail', wear: 'Trekking shoes & sun hat' },
      { day: 4, route: 'Ravello Villa Cimbrone Infinity Terrace', temp: '26° / 18°C', cond: '☀️ Bright gardens', wear: 'Summer dress / polo' },
      { day: 5, route: 'Amalfi Duomo & Paper Mill Museum', temp: '27° / 19°C', cond: '☀️ Coastal breeze', wear: 'Cotton tee & shorts' },
      { day: 6, route: 'Positano Sunset & Return to Naples', temp: '26° / 18°C', cond: '🌤️ Pleasant evening', wear: 'Casual evening wear' },
    ],
    defaultExpenses: [
      { id: 'exp-a1', title: 'Private Capri Gozzo Boat Charter with Prosecco', amount: 38200, category: 'activities', date: 'Day 2 • 2026-06-13', dayNumber: 2, paymentMethod: 'Card', notes: '420 EUR ≈ ₹38,200 INR', createdAt: 1729000000000 },
      { id: 'exp-a2', title: 'Positano Cliffside Sea-View Suite (4 Nights)', amount: 132000, category: 'stay', date: 'Day 1-4 • 2026-06-12', dayNumber: 1, paymentMethod: 'Card', notes: '1,450 EUR ≈ ₹132,000 INR', createdAt: 1729100000000 },
      { id: 'exp-a3', title: 'Neapolitan Pizza, Scialatielli Seafood & Wine', amount: 28500, category: 'food', date: 'Day 1-6 • 2026-06-14', dayNumber: 2, paymentMethod: 'Card', notes: '315 EUR ≈ ₹28,500 INR', createdAt: 1729200000000 },
      { id: 'exp-a4', title: 'Naples Airport Private Van & High-Speed Frecciarossa', amount: 22000, category: 'transport', date: 'Day 1 & 6 • 2026-06-12', dayNumber: 1, paymentMethod: 'Card', notes: '240 EUR ≈ ₹22,000 INR', createdAt: 1729300000000 },
    ]
  }
}

export function findTripRegistryMeta(tripId: string): TripRegistryItem | null {
  const normalized = (tripId || '').trim().toLowerCase()
  if (!normalized) return null
  if (TRIP_REGISTRY[normalized]) return TRIP_REGISTRY[normalized]

  // Matching variations (only when the identifier clearly names a built-in trip)
  if (/\bkedar/i.test(normalized)) return TRIP_REGISTRY.kedarnath
  if (/\b(tokyo|japan)\b/i.test(normalized)) return TRIP_REGISTRY.tokyo
  if (/\b(dubai|uae)\b/i.test(normalized)) return TRIP_REGISTRY.dubai
  if (/\b(swiss|zermatt|switzerland)\b/i.test(normalized)) return TRIP_REGISTRY.swiss
  if (/\b(amalfi|italy)\b/i.test(normalized)) return TRIP_REGISTRY.amalfi
  if (/\b(ladakh|leh)\b/i.test(normalized)) return TRIP_REGISTRY.ladakh
  if (/\bgoa\b/i.test(normalized)) return TRIP_REGISTRY.goa

  return null
}

export function getTripMeta(tripId: string): TripRegistryItem {
  return findTripRegistryMeta(tripId) || TRIP_REGISTRY.kedarnath
}

export const DOMESTIC_TRIPS = Object.values(TRIP_REGISTRY)
  .filter(t => !t.isInternational)
  .map(t => ({ ...t, status: 'Completed' as const }))
export const INTERNATIONAL_TRIPS = Object.values(TRIP_REGISTRY)
  .filter(t => t.isInternational)
  .map(t => ({ ...t, status: 'Completed' as const }))
