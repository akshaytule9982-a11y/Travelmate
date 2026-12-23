export interface GeoPoint {
  name: string;
  lat: number;
  lng: number;
  country?: string;
  countryCode?: string;
  admin1?: string;
}

export interface RouteFacts {
  origin: GeoPoint;
  destination: GeoPoint;
  mode: string;
  airKm: number;
  roadKm: number | null;
  oneWayKm: number;
  roundTripTransitKm: number;
  estimatedTotalKm: number;
  oneWayDriveHours: number | null;
  transitDaysOneWay: number;
  minRoundTripDays: number;
  landRoutePossible: boolean;
  modePossible: boolean;
  modeInfeasibleReason: string;
  stopoverCities: Array<{ name: string; lat: number; lng: number; kmFromOrigin: number }>;
  estimatedMinBudget: number;
}

// Major transit hubs & highway cities for instant 0ms corridor stopover snapping along OSRM geometry
const MAJOR_HUBS: Array<{ name: string; lat: number; lng: number }> = [
  { name: 'Mumbai', lat: 19.076, lng: 72.8777 },
  { name: 'Pune', lat: 18.5204, lng: 73.8567 },
  { name: 'Nashik', lat: 19.9975, lng: 73.7898 },
  { name: 'Dhule', lat: 20.9042, lng: 74.7749 },
  { name: 'Aurangabad', lat: 19.8762, lng: 75.3433 },
  { name: 'Solapur', lat: 17.6599, lng: 75.9064 },
  { name: 'Kolhapur', lat: 16.705, lng: 74.2433 },
  { name: 'Nagpur', lat: 21.1458, lng: 79.0882 },
  { name: 'Surat', lat: 21.1702, lng: 72.8311 },
  { name: 'Vadodara', lat: 22.3072, lng: 73.1812 },
  { name: 'Ahmedabad', lat: 23.0225, lng: 72.5714 },
  { name: 'Indore', lat: 22.7196, lng: 75.8577 },
  { name: 'Bhopal', lat: 23.2599, lng: 77.4126 },
  { name: 'Ujjain', lat: 23.1765, lng: 75.7885 },
  { name: 'Jabalpur', lat: 23.1815, lng: 79.9864 },
  { name: 'Gwalior', lat: 26.2183, lng: 78.1828 },
  { name: 'Jhansi', lat: 25.4484, lng: 78.5685 },
  { name: 'Udaipur', lat: 24.5854, lng: 73.7125 },
  { name: 'Kota', lat: 25.2138, lng: 75.8648 },
  { name: 'Jaipur', lat: 26.9124, lng: 75.7873 },
  { name: 'Jodhpur', lat: 26.2389, lng: 73.0243 },
  { name: 'Agra', lat: 27.1767, lng: 78.0081 },
  { name: 'Delhi NCR', lat: 28.6139, lng: 77.209 },
  { name: 'Gurugram', lat: 28.4595, lng: 77.0266 },
  { name: 'Chandigarh', lat: 30.7333, lng: 76.7794 },
  { name: 'Ambala', lat: 30.3782, lng: 76.7767 },
  { name: 'Amritsar', lat: 31.634, lng: 74.8723 },
  { name: 'Pathankot', lat: 32.2689, lng: 75.6497 },
  { name: 'Jammu', lat: 32.7266, lng: 74.857 },
  { name: 'Srinagar', lat: 34.0837, lng: 74.7973 },
  { name: 'Leh', lat: 34.1526, lng: 77.5771 },
  { name: 'Manali', lat: 32.2432, lng: 77.1892 },
  { name: 'Shimla', lat: 31.1048, lng: 77.1734 },
  { name: 'Dehradun', lat: 30.3165, lng: 78.0322 },
  { name: 'Rishikesh', lat: 30.0869, lng: 78.2676 },
  { name: 'Lucknow', lat: 26.8467, lng: 80.9462 },
  { name: 'Varanasi', lat: 25.3176, lng: 82.9739 },
  { name: 'Patna', lat: 25.5941, lng: 85.1376 },
  { name: 'Kolkata', lat: 22.5726, lng: 88.3639 },
  { name: 'Siliguri', lat: 26.7271, lng: 88.3953 },
  { name: 'Guwahati', lat: 26.1445, lng: 91.7362 },
  { name: 'Bhubaneswar', lat: 20.2961, lng: 85.8245 },
  { name: 'Visakhapatnam', lat: 17.6868, lng: 83.2185 },
  { name: 'Vijayawada', lat: 16.5062, lng: 80.648 },
  { name: 'Hyderabad', lat: 17.385, lng: 78.4867 },
  { name: 'Bengaluru', lat: 12.9716, lng: 77.5946 },
  { name: 'Mysuru', lat: 12.2958, lng: 76.6394 },
  { name: 'Chennai', lat: 13.0827, lng: 80.2707 },
  { name: 'Madurai', lat: 9.9252, lng: 78.1198 },
  { name: 'Kochi', lat: 9.9312, lng: 76.2673 },
  { name: 'Thiruvananthapuram', lat: 8.5241, lng: 76.9366 },
  { name: 'Goa (Panaji)', lat: 15.4909, lng: 73.8278 },
  { name: 'Mangaluru', lat: 12.9141, lng: 74.856 },
  { name: 'Hubballi', lat: 15.3647, lng: 75.124 },
  { name: 'Belagavi', lat: 15.8497, lng: 74.4977 },
  { name: 'Raipur', lat: 21.2514, lng: 81.6296 },
  { name: 'Ranchi', lat: 23.3441, lng: 85.3096 },
  { name: 'Silvassa', lat: 20.2738, lng: 73.0082 },
  { name: 'Ratlam', lat: 23.3315, lng: 75.0367 },
  { name: 'Chittorgarh', lat: 24.8887, lng: 74.6269 },
  { name: 'Karnal', lat: 29.6857, lng: 76.9905 },
  { name: 'Panipat', lat: 29.3909, lng: 76.9635 },
  { name: 'Puri', lat: 19.8135, lng: 85.8312 },
  { name: 'Cuttack', lat: 20.4625, lng: 85.883 },
  { name: 'Kharagpur', lat: 22.346, lng: 87.232 },
  { name: 'Darjeeling', lat: 27.041, lng: 88.2663 },
  { name: 'Ayodhya', lat: 26.7922, lng: 82.1998 },
  { name: 'Gorakhpur', lat: 26.7606, lng: 83.3732 },
  { name: 'Prayagraj', lat: 25.4358, lng: 81.8463 },
  { name: 'Sambalpur', lat: 21.4669, lng: 83.9812 },
  { name: 'Bilaspur', lat: 22.0797, lng: 82.1409 },
  { name: 'Kathmandu', lat: 27.7172, lng: 85.324 },
  { name: 'Pokhara', lat: 28.2096, lng: 83.9856 },
];

const ISLAND_COUNTRY_CODES = new Set([
  'JP', 'ID', 'MV', 'LK', 'SG', 'IS', 'AU', 'NZ', 'PH', 'TW', 'MU', 'CU', 'JM', 'BS', 'DO', 'PR', 'MG', 'FJ', 'SC', 'CV', 'CY', 'MT', 'IE',
]);

const CONTINENTAL_REGIONS: Array<Set<string>> = [
  new Set(['IN', 'NP', 'BT']), // South Asia overland corridor
  new Set(['FR', 'CH', 'DE', 'IT', 'ES', 'PT', 'AT', 'NL', 'BE', 'LU', 'PL', 'CZ', 'SK', 'HU', 'RO', 'BG', 'GR', 'HR', 'SI', 'DK', 'SE', 'NO', 'FI', 'EE', 'LV', 'LT', 'BA', 'RS', 'ME', 'AL', 'MK', 'TR', 'AD', 'LI', 'MC', 'SM', 'GB']), // Europe (+ Eurotunnel/ferry UK)
  new Set(['US', 'CA', 'MX']), // North America
  new Set(['BR', 'AR', 'CL', 'PE', 'CO', 'EC', 'BO', 'PY', 'UY']), // South America
  new Set(['TH', 'VN', 'KH', 'LA', 'MY', 'MM']), // Mainland SE Asia
  new Set(['AE', 'OM', 'SA', 'QA', 'KW', 'BH', 'JO']), // Middle East GCC/Levant
  new Set(['ZA', 'NA', 'BW', 'ZW', 'ZM', 'TZ', 'KE', 'UG', 'RW', 'ET']), // East/Southern Africa
  new Set(['MA', 'TN', 'DZ']), // Maghreb
];

function areCountriesLandConnected(codeA?: string, codeB?: string): boolean | null {
  if (!codeA || !codeB) return null;
  const a = codeA.toUpperCase();
  const b = codeB.toUpperCase();
  if (ISLAND_COUNTRY_CODES.has(a) && a !== b) return false;
  if (ISLAND_COUNTRY_CODES.has(b) && a !== b) return false;
  if (a === b) return true;
  for (const region of CONTINENTAL_REGIONS) {
    if (region.has(a) && region.has(b)) return true;
  }
  return false;
}

const HILL_OR_REMOTE_DESTINATIONS = [
  'shimla', 'manali', 'leh', 'ladakh', 'spiti', 'kasol', 'dharamshala', 'mcleod',
  'dalhousie', 'mussoorie', 'nainital', 'kedarnath', 'badrinath', 'rishikesh',
  'gangtok', 'darjeeling', 'munnar', 'ooty', 'kodaikanal', 'coorg', 'tawang', 'shillong',
  'zermatt', 'lauterbrunnen', 'interlaken', 'jungfrau', 'titlis', 'grindelwald', 'chamonix',
  'cusco', 'machu picchu', 'banff', 'queenstown'
];

const STRICT_ISLAND_KEYWORDS = [
  'andaman', 'port blair', 'lakshadweep', 'bali', 'maldives', 'sri lanka', 'phuket',
  'mauritius', 'hawaii', 'maui', 'honolulu', 'iceland', 'santorini', 'seychelles',
  'madagascar', 'fiji', 'bora bora', 'tasmania', 'new zealand', 'newzland', 'new zeland'
];

// Fast canonical coordinates for famous regions/states/islands/capitals worldwide
const PLACE_ALIASES: Record<string, GeoPoint> = {
  goa: { name: 'Goa', lat: 15.4909, lng: 73.8278, country: 'India', countryCode: 'IN' },
  kerala: { name: 'Kerala (Kochi)', lat: 9.9312, lng: 76.2673, country: 'India', countryCode: 'IN' },
  ladakh: { name: 'Leh Ladakh', lat: 34.1526, lng: 77.5771, country: 'India', countryCode: 'IN' },
  'leh ladakh': { name: 'Leh Ladakh', lat: 34.1526, lng: 77.5771, country: 'India', countryCode: 'IN' },
  kashmir: { name: 'Kashmir (Srinagar)', lat: 34.0837, lng: 74.7973, country: 'India', countryCode: 'IN' },
  'jammu & kashmir': { name: 'Kashmir (Srinagar)', lat: 34.0837, lng: 74.7973, country: 'India', countryCode: 'IN' },
  'himachal pradesh': { name: 'Himachal Pradesh (Shimla)', lat: 31.1048, lng: 77.1734, country: 'India', countryCode: 'IN' },
  himachal: { name: 'Himachal Pradesh (Shimla)', lat: 31.1048, lng: 77.1734, country: 'India', countryCode: 'IN' },
  rajasthan: { name: 'Rajasthan (Jaipur)', lat: 26.9124, lng: 75.7873, country: 'India', countryCode: 'IN' },
  uttarakhand: { name: 'Uttarakhand (Rishikesh)', lat: 30.0869, lng: 78.2676, country: 'India', countryCode: 'IN' },
  'andhra pradesh': { name: 'Andhra Pradesh (Visakhapatnam)', lat: 17.6868, lng: 83.2185, country: 'India', countryCode: 'IN' },
  sikkim: { name: 'Sikkim (Gangtok)', lat: 27.3314, lng: 88.6138, country: 'India', countryCode: 'IN' },
  coorg: { name: 'Coorg (Madikeri)', lat: 12.4244, lng: 75.7382, country: 'India', countryCode: 'IN' },
  andaman: { name: 'Andaman (Port Blair)', lat: 11.6234, lng: 92.7265, country: 'India', countryCode: 'IN' },
  bali: { name: 'Bali', lat: -8.4095, lng: 115.1889, country: 'Indonesia', countryCode: 'ID' },
  maldives: { name: 'Maldives', lat: 4.1755, lng: 73.5093, country: 'Maldives', countryCode: 'MV' },
  thailand: { name: 'Thailand (Bangkok)', lat: 13.7563, lng: 100.5018, country: 'Thailand', countryCode: 'TH' },
  'sri lanka': { name: 'Sri Lanka (Colombo)', lat: 6.9271, lng: 79.8612, country: 'Sri Lanka', countryCode: 'LK' },
  vietnam: { name: 'Vietnam (Hanoi)', lat: 21.0278, lng: 105.8342, country: 'Vietnam', countryCode: 'VN' },
  japan: { name: 'Japan (Tokyo)', lat: 35.6762, lng: 139.6503, country: 'Japan', countryCode: 'JP' },
  tokyo: { name: 'Tokyo', lat: 35.6762, lng: 139.6503, country: 'Japan', countryCode: 'JP' },
  kyoto: { name: 'Kyoto', lat: 35.0116, lng: 135.7681, country: 'Japan', countryCode: 'JP' },
  dubai: { name: 'Dubai', lat: 25.2048, lng: 55.2708, country: 'UAE', countryCode: 'AE' },
  singapore: { name: 'Singapore', lat: 1.3521, lng: 103.8198, country: 'Singapore', countryCode: 'SG' },
  spiti: { name: 'Spiti Valley (Kaza)', lat: 32.2276, lng: 78.0706, country: 'India', countryCode: 'IN' },
  'spiti valley': { name: 'Spiti Valley (Kaza)', lat: 32.2276, lng: 78.0706, country: 'India', countryCode: 'IN' },
  'new zealand': { name: 'New Zealand (Auckland)', lat: -36.8485, lng: 174.7633, country: 'New Zealand', countryCode: 'NZ' },
  newzland: { name: 'New Zealand (Auckland)', lat: -36.8485, lng: 174.7633, country: 'New Zealand', countryCode: 'NZ' },
  newzealand: { name: 'New Zealand (Auckland)', lat: -36.8485, lng: 174.7633, country: 'New Zealand', countryCode: 'NZ' },
  'new zeland': { name: 'New Zealand (Auckland)', lat: -36.8485, lng: 174.7633, country: 'New Zealand', countryCode: 'NZ' },
  africa: { name: 'Africa (Nairobi)', lat: -1.2921, lng: 36.8219, country: 'Kenya', countryCode: 'KE' },
  switzerland: { name: 'Switzerland (Zurich)', lat: 47.3769, lng: 8.5417, country: 'Switzerland', countryCode: 'CH' },
  swiss: { name: 'Switzerland (Zurich)', lat: 47.3769, lng: 8.5417, country: 'Switzerland', countryCode: 'CH' },
  zurich: { name: 'Zurich, Switzerland', lat: 47.3769, lng: 8.5417, country: 'Switzerland', countryCode: 'CH' },
  interlaken: { name: 'Interlaken, Switzerland', lat: 46.6863, lng: 7.8632, country: 'Switzerland', countryCode: 'CH' },
  lucerne: { name: 'Lucerne, Switzerland', lat: 47.0502, lng: 8.3093, country: 'Switzerland', countryCode: 'CH' },
  zermatt: { name: 'Zermatt, Switzerland', lat: 46.0207, lng: 7.7491, country: 'Switzerland', countryCode: 'CH' },
  geneva: { name: 'Geneva, Switzerland', lat: 46.2044, lng: 6.1432, country: 'Switzerland', countryCode: 'CH' },
  italy: { name: 'Italy (Rome)', lat: 41.9028, lng: 12.4964, country: 'Italy', countryCode: 'IT' },
  rome: { name: 'Rome, Italy', lat: 41.9028, lng: 12.4964, country: 'Italy', countryCode: 'IT' },
  australia: { name: 'Australia (Sydney)', lat: -33.8688, lng: 151.2093, country: 'Australia', countryCode: 'AU' },
  sydney: { name: 'Sydney, Australia', lat: -33.8688, lng: 151.2093, country: 'Australia', countryCode: 'AU' },
  france: { name: 'France (Paris)', lat: 48.8566, lng: 2.3522, country: 'France', countryCode: 'FR' },
  paris: { name: 'Paris, France', lat: 48.8566, lng: 2.3522, country: 'France', countryCode: 'FR' },
  uk: { name: 'United Kingdom (London)', lat: 51.5072, lng: -0.1276, country: 'United Kingdom', countryCode: 'GB' },
  london: { name: 'London, UK', lat: 51.5072, lng: -0.1276, country: 'United Kingdom', countryCode: 'GB' },
  usa: { name: 'United States (New York)', lat: 40.7128, lng: -74.006, country: 'United States', countryCode: 'US' },
  'new york': { name: 'New York, USA', lat: 40.7128, lng: -74.006, country: 'United States', countryCode: 'US' },
  canada: { name: 'Canada (Toronto)', lat: 43.6532, lng: -79.3832, country: 'Canada', countryCode: 'CA' },
  spain: { name: 'Spain (Barcelona)', lat: 41.3874, lng: 2.1686, country: 'Spain', countryCode: 'ES' },
  germany: { name: 'Germany (Berlin)', lat: 52.52, lng: 13.405, country: 'Germany', countryCode: 'DE' },
  greece: { name: 'Greece (Athens)', lat: 37.9838, lng: 23.7275, country: 'Greece', countryCode: 'GR' },
  turkey: { name: 'Turkey (Istanbul)', lat: 41.0082, lng: 28.9784, country: 'Turkey', countryCode: 'TR' },
  egypt: { name: 'Egypt (Cairo)', lat: 30.0444, lng: 31.2357, country: 'Egypt', countryCode: 'EG' },
  iceland: { name: 'Iceland (Reykjavik)', lat: 64.1466, lng: -21.9426, country: 'Iceland', countryCode: 'IS' },
  norway: { name: 'Norway (Oslo)', lat: 59.9139, lng: 10.7522, country: 'Norway', countryCode: 'NO' },
  netherlands: { name: 'Netherlands (Amsterdam)', lat: 52.3676, lng: 4.9041, country: 'Netherlands', countryCode: 'NL' },
  austria: { name: 'Austria (Vienna)', lat: 48.2082, lng: 16.3738, country: 'Austria', countryCode: 'AT' },
  portugal: { name: 'Portugal (Lisbon)', lat: 38.7223, lng: -9.1393, country: 'Portugal', countryCode: 'PT' },
  peru: { name: 'Peru (Lima)', lat: -12.0464, lng: -77.0428, country: 'Peru', countryCode: 'PE' },
  brazil: { name: 'Brazil (Rio de Janeiro)', lat: -22.9068, lng: -43.1729, country: 'Brazil', countryCode: 'BR' },
  mexico: { name: 'Mexico (Mexico City)', lat: 19.4326, lng: -99.1332, country: 'Mexico', countryCode: 'MX' },
  'south korea': { name: 'South Korea (Seoul)', lat: 37.5665, lng: 126.978, country: 'South Korea', countryCode: 'KR' },
  seoul: { name: 'Seoul, South Korea', lat: 37.5665, lng: 126.978, country: 'South Korea', countryCode: 'KR' },
  'south africa': { name: 'South Africa (Cape Town)', lat: -33.9249, lng: 18.4241, country: 'South Africa', countryCode: 'ZA' },
  morocco: { name: 'Morocco (Marrakech)', lat: 31.6295, lng: -7.9811, country: 'Morocco', countryCode: 'MA' },
  puri: { name: 'Puri', lat: 19.8135, lng: 85.8312, country: 'India', countryCode: 'IN' },
  'jagannath temple': { name: 'Jagannath Temple, Puri', lat: 19.8049, lng: 85.8179, country: 'India', countryCode: 'IN' },
  'jagnannath temple': { name: 'Jagannath Temple, Puri', lat: 19.8049, lng: 85.8179, country: 'India', countryCode: 'IN' },
  'jagannath puri': { name: 'Jagannath Temple, Puri', lat: 19.8049, lng: 85.8179, country: 'India', countryCode: 'IN' },
  jagannath: { name: 'Jagannath Temple, Puri', lat: 19.8049, lng: 85.8179, country: 'India', countryCode: 'IN' },
  ayodhya: { name: 'Ayodhya', lat: 26.7922, lng: 82.1998, country: 'India', countryCode: 'IN' },
  'ram mandir': { name: 'Ram Mandir, Ayodhya', lat: 26.7956, lng: 82.1944, country: 'India', countryCode: 'IN' },
  'ram janmabhoomi': { name: 'Ram Mandir, Ayodhya', lat: 26.7956, lng: 82.1944, country: 'India', countryCode: 'IN' },
  darjeeling: { name: 'Darjeeling', lat: 27.041, lng: 88.2663, country: 'India', countryCode: 'IN' },
  dargleing: { name: 'Darjeeling', lat: 27.041, lng: 88.2663, country: 'India', countryCode: 'IN' },
  kolkata: { name: 'Kolkata', lat: 22.5726, lng: 88.3639, country: 'India', countryCode: 'IN' },
  nepal: { name: 'Nepal (Kathmandu)', lat: 27.7172, lng: 85.324, country: 'Nepal', countryCode: 'NP' },
  kathmandu: { name: 'Kathmandu, Nepal', lat: 27.7172, lng: 85.324, country: 'Nepal', countryCode: 'NP' },
  pokhara: { name: 'Pokhara, Nepal', lat: 28.2096, lng: 83.9856, country: 'Nepal', countryCode: 'NP' },
  pashupatinath: { name: 'Pashupatinath Temple, Kathmandu', lat: 27.7104, lng: 85.3487, country: 'Nepal', countryCode: 'NP' },
  janakpur: { name: 'Janakpur, Nepal', lat: 26.7288, lng: 85.9263, country: 'Nepal', countryCode: 'NP' },
  lumbini: { name: 'Lumbini, Nepal', lat: 27.4698, lng: 83.2757, country: 'Nepal', countryCode: 'NP' },
  bhubaneswar: { name: 'Bhubaneswar', lat: 20.2961, lng: 85.8245, country: 'India', countryCode: 'IN' },
  konark: { name: 'Konark', lat: 19.8876, lng: 86.0945, country: 'India', countryCode: 'IN' },
  varanasi: { name: 'Varanasi', lat: 25.3176, lng: 82.9739, country: 'India', countryCode: 'IN' },
  'bodh gaya': { name: 'Bodh Gaya', lat: 24.6961, lng: 84.987, country: 'India', countryCode: 'IN' },
  siliguri: { name: 'Siliguri', lat: 26.7271, lng: 88.3953, country: 'India', countryCode: 'IN' },
  gangtok: { name: 'Gangtok', lat: 27.3314, lng: 88.6138, country: 'India', countryCode: 'IN' },
};

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const geoCache = new Map<string, GeoPoint>();
const routeCache = new Map<string, RouteFacts>();
const MAX_GEO_CACHE_ENTRIES = 1000;
const MAX_ROUTE_CACHE_ENTRIES = 400;

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, maxEntries: number) {
  if (map.has(key)) map.delete(key);
  while (map.size >= maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
    else break;
  }
  map.set(key, value);
}

export async function geocodePlace(query: string): Promise<GeoPoint | null> {
  const clean = query.trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  const key = clean.toLowerCase();
  if (geoCache.has(key)) return geoCache.get(key)!;

  if (PLACE_ALIASES[key]) {
    setBoundedMap(geoCache, key, PLACE_ALIASES[key], MAX_GEO_CACHE_ENTRIES);
    return PLACE_ALIASES[key];
  }

  // Quick check against MAJOR_HUBS for exact city match (~0ms)
  const exactHub = MAJOR_HUBS.find(
    h => h.name.toLowerCase() === key || h.name.toLowerCase().startsWith(key + ' ')
  );
  if (exactHub) {
    const pt: GeoPoint = { name: exactHub.name, lat: exactHub.lat, lng: exactHub.lng, country: 'India', countryCode: 'IN' };
    setBoundedMap(geoCache, key, pt, MAX_GEO_CACHE_ENTRIES);
    return pt;
  }

  try {
    const r = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=10&language=en&format=json`,
      { signal: AbortSignal.timeout(2200) }
    );
    if (r.ok) {
      const d = await r.json();
      const results: any[] = d.results || [];
      if (results.length > 0) {
        // Pick the most prominent populated match worldwide (avoids tiny hamlets hijacking major cities)
        const ranked = [...results].sort((a, b) => (Number(b.population) || 0) - (Number(a.population) || 0));
        const hit = ranked[0];
        const pt: GeoPoint = {
          name: hit.name || clean,
          lat: Number(hit.latitude),
          lng: Number(hit.longitude),
          country: hit.country,
          countryCode: hit.country_code ? String(hit.country_code).toUpperCase() : undefined,
          admin1: hit.admin1,
        };
        setBoundedMap(geoCache, key, pt, MAX_GEO_CACHE_ENTRIES);
        return pt;
      }
    }
  } catch {}

  // Global Nominatim fallback with countryCode extraction
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(clean)}&format=json&addressdetails=1&limit=1`,
      {
        headers: { 'User-Agent': 'TravelMate-App/1.0' },
        signal: AbortSignal.timeout(2200),
      }
    );
    if (r.ok) {
      const arr = await r.json();
      if (Array.isArray(arr) && arr[0]) {
        const addr = arr[0].address || {};
        const pt: GeoPoint = {
          name: clean,
          lat: Number(arr[0].lat),
          lng: Number(arr[0].lon),
          country: addr.country ? String(addr.country) : undefined,
          countryCode: addr.country_code ? String(addr.country_code).toUpperCase() : undefined,
          admin1: addr.state ? String(addr.state) : undefined,
        };
        setBoundedMap(geoCache, key, pt, MAX_GEO_CACHE_ENTRIES);
        return pt;
      }
    }
  } catch {}

  return null;
}

function nearestHub(lat: number, lng: number, excludeLower: Set<string>): { name: string; lat: number; lng: number } | null {
  let best: { name: string; lat: number; lng: number } | null = null;
  let bestDist = Infinity;
  for (const h of MAJOR_HUBS) {
    if (excludeLower.has(h.name.toLowerCase())) continue;
    const d = haversineKm(lat, lng, h.lat, h.lng);
    if (d < bestDist) {
      bestDist = d;
      best = h;
    }
  }
  return bestDist <= 180 ? best : null;
}

export async function computeRealRouteFacts(
  originName: string,
  destinationName: string,
  mode: string = 'Car',
  requestedDays: number = 1,
  travelers: number = 2
): Promise<RouteFacts | null> {
  const normMode = (mode || 'Car').trim();
  const cacheKey = `${originName.trim().toLowerCase()}|${destinationName.trim().toLowerCase()}|${normMode.toLowerCase()}|${requestedDays}|${travelers}`;
  if (routeCache.has(cacheKey)) return routeCache.get(cacheKey)!;

  const [origin, destination] = await Promise.all([
    geocodePlace(originName),
    geocodePlace(destinationName),
  ]);

  if (!origin || !destination) return null;

  const airKm = Math.round(haversineKm(origin.lat, origin.lng, destination.lat, destination.lng));

  let roadKm: number | null = null;
  let oneWayDriveHours: number | null = null;
  let landRoutePossible = true;
  let routeCoords: Array<[number, number]> = [];

  const destLower = destinationName.toLowerCase();
  const originLower = originName.toLowerCase();
  const regionLandConnected = areCountriesLandConnected(origin.countryCode, destination.countryCode);
  const crossOceanHeuristic =
    regionLandConnected === false ||
    (regionLandConnected === null && airKm > 2400) ||
    STRICT_ISLAND_KEYWORDS.some(k => destLower.includes(k) && !originLower.includes(k));

  if (!crossOceanHeuristic && airKm >= 2) {
    try {
      const osrmRes = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=simplified&geometries=geojson`,
        { signal: AbortSignal.timeout(3000) }
      );
      if (osrmRes.ok) {
        const osrmData = await osrmRes.json();
        const r = osrmData.routes?.[0];
        if (r && r.distance > 0) {
          roadKm = Math.round(r.distance / 1000);
          // Real India / mountain road pace averages ~52-58 km/h including traffic/breaks/hills
          const isHill = HILL_OR_REMOTE_DESTINATIONS.some(k => destLower.includes(k));
          const avgSpeed = isHill ? 48 : 56;
          oneWayDriveHours = Number((roadKm / avgSpeed).toFixed(1));
          if (Array.isArray(r.geometry?.coordinates)) {
            routeCoords = r.geometry.coordinates;
          }
        } else {
          landRoutePossible = false;
        }
      }
    } catch {
      // Fall back to Haversine road multiplier if OSRM momentarily times out
      roadKm = Math.round(airKm * 1.28);
      const isHill = HILL_OR_REMOTE_DESTINATIONS.some(k => destLower.includes(k));
      oneWayDriveHours = Number((roadKm / (isHill ? 48 : 56)).toFixed(1));
    }
  } else if (crossOceanHeuristic) {
    landRoutePossible = false;
  }

  const lowerMode = normMode.toLowerCase();
  const isHill = HILL_OR_REMOTE_DESTINATIONS.some(k => destLower.includes(k));

  let oneWayKm = roadKm ?? Math.round(airKm * 1.28);
  let transitDaysOneWay = 1;
  let modePossible = true;
  let modeInfeasibleReason = '';

  if (lowerMode === 'car') {
    if (!landRoutePossible) {
      modePossible = false;
      oneWayKm = airKm;
      transitDaysOneWay = 1;
      modeInfeasibleReason = `Travelling by Car from ${origin.name} to ${destination.name} (${airKm.toLocaleString('en-IN')} km) is not possible because there is no continuous drivable road route. Recommend switching to Flight.`;
    } else {
      oneWayKm = roadKm ?? Math.round(airKm * 1.28);
      // Max comfortable highway+hill driving ~580 km/day (~10 hrs driving)
      transitDaysOneWay = oneWayKm <= 300 ? 1 : Math.max(1, Math.ceil(oneWayKm / 600));
    }
  } else if (lowerMode === 'train') {
    if (!landRoutePossible) {
      modePossible = false;
      oneWayKm = airKm;
      modeInfeasibleReason = `Direct Train travel from ${origin.name} to ${destination.name} is not possible across sea/international borders. Recommend Flight.`;
    } else {
      oneWayKm = Math.round((roadKm ?? airKm * 1.25) * 0.96);
      const hours = oneWayKm / 56 + (isHill ? 5 : 1);
      transitDaysOneWay = oneWayKm <= 420 ? 1 : Math.max(1, Math.ceil(hours / 22));
    }
  } else if (lowerMode === 'bus') {
    if (!landRoutePossible) {
      modePossible = false;
      oneWayKm = airKm;
      modeInfeasibleReason = `Travelling by Bus from ${origin.name} to ${destination.name} is not possible without a land route. Recommend Flight.`;
    } else {
      oneWayKm = roadKm ?? Math.round(airKm * 1.28);
      const hours = oneWayKm / 44 + 2;
      transitDaysOneWay = oneWayKm <= 380 ? 1 : Math.max(1, Math.ceil(hours / 18));
    }
  } else {
    // Flight
    oneWayKm = airKm + (isHill ? 120 : 25);
    transitDaysOneWay = airKm > 4500 ? 2 : 1;
  }

  // Minimum realistic round-trip days:
  // If same-day reach (<= 300 km car, <= 420 km train, or flight), min is 1-2 days.
  // If multi-day transit (>= 2 days each way), you need going transit + at least 1 full stay day + return transit.
  const minRoundTripDays =
    !modePossible
      ? Math.max(3, requestedDays)
      : transitDaysOneWay >= 2
        ? transitDaysOneWay * 2 + 1
        : oneWayKm > 320 && lowerMode !== 'flight'
          ? 3
          : 1;

  const effectiveDays = Math.max(requestedDays, minRoundTripDays);
  const roundTripTransitKm = oneWayKm * 2;
  const stayDays = Math.max(1, effectiveDays - (transitDaysOneWay >= 2 ? transitDaysOneWay * 2 : oneWayKm > 320 && lowerMode !== 'flight' ? 2 : 0));
  const localSightseeingKm = stayDays * 45;
  const estimatedTotalKm = roundTripTransitKm + localSightseeingKm;

  // Snap intermediate stopover cities along the real OSRM corridor for multi-day road/bus drives
  const stopoverCities: Array<{ name: string; lat: number; lng: number; kmFromOrigin: number }> = [];
  if (transitDaysOneWay >= 2 && routeCoords.length >= 4 && landRoutePossible) {
    const exclude = new Set<string>([origin.name.toLowerCase(), destination.name.toLowerCase()]);
    for (let leg = 1; leg < transitDaysOneWay; leg++) {
      const frac = leg / transitDaysOneWay;
      const idx = Math.min(routeCoords.length - 1, Math.max(0, Math.round((routeCoords.length - 1) * frac)));
      const [lng, lat] = routeCoords[idx];
      const hub = nearestHub(lat, lng, exclude);
      if (hub) {
        exclude.add(hub.name.toLowerCase());
        stopoverCities.push({
          name: hub.name,
          lat: hub.lat,
          lng: hub.lng,
          kmFromOrigin: Math.round(oneWayKm * frac),
        });
      } else {
        stopoverCities.push({
          name: `Highway Halt (${Math.round(oneWayKm * frac)} km)`,
          lat: Number(lat.toFixed(4)),
          lng: Number(lng.toFixed(4)),
          kmFromOrigin: Math.round(oneWayKm * frac),
        });
      }
    }
  }

  // Realistic 2026 minimum INR cost baseline (transit + stay + food) for N travelers across effectiveDays
  const safeTravelers = Math.max(1, travelers || 2);
  const roomsNeeded = Math.ceil(safeTravelers / 2);
  const stayPerDay = roomsNeeded * 1600;
  const foodPerDay = safeTravelers * 650;
  let transportMinCost = 0;

  if (lowerMode === 'car') {
    transportMinCost = Math.round(estimatedTotalKm * 8.5); // fuel + tolls + hill wear
  } else if (lowerMode === 'train') {
    transportMinCost = Math.round(oneWayKm * 2 * 1.45 * safeTravelers + (isHill ? 3500 : 1200));
  } else if (lowerMode === 'bus') {
    transportMinCost = Math.round(oneWayKm * 2 * 1.75 * safeTravelers + 1000);
  } else {
    const roundTripPerPerson =
      airKm > 2500 ? Math.max(24000, airKm * 7.5) : Math.max(7000, Math.min(18000, airKm * 6.2));
    transportMinCost = Math.round(roundTripPerPerson * safeTravelers + (isHill ? 4000 : 1500));
  }

  const estimatedMinBudget = Math.round(
    transportMinCost + Math.max(0, effectiveDays - 1) * stayPerDay + effectiveDays * foodPerDay
  );

  const facts: RouteFacts = {
    origin,
    destination,
    mode: normMode,
    airKm,
    roadKm,
    oneWayKm,
    roundTripTransitKm,
    estimatedTotalKm,
    oneWayDriveHours,
    transitDaysOneWay,
    minRoundTripDays,
    landRoutePossible,
    modePossible,
    modeInfeasibleReason,
    stopoverCities,
    estimatedMinBudget,
  };

  setBoundedMap(routeCache, cacheKey, facts, MAX_ROUTE_CACHE_ENTRIES);
  return facts;
}

export function formatRouteFactsForPrompt(facts: RouteFacts, requestedDays: number): string {
  const effectiveDays = Math.max(requestedDays, facts.minRoundTripDays);
  const lines: string[] = [
    `VERIFIED REAL GEOGRAPHIC & ROUTING DATA (USE THESE EXACT REAL NUMBERS — DO NOT INVENT SHORTER DISTANCES OR 1-DAY TELEPORTATION):`,
    `- Origin: ${facts.origin.name} (${facts.origin.lat.toFixed(4)}, ${facts.origin.lng.toFixed(4)})`,
    `- Destination: ${facts.destination.name} (${facts.destination.lat.toFixed(4)}, ${facts.destination.lng.toFixed(4)})`,
    `- Real Straight-Line Distance: ${facts.airKm} km`,
    `- Real One-Way ${facts.mode} Distance: ${facts.oneWayKm} km${facts.oneWayDriveHours ? ` (~${facts.oneWayDriveHours} hrs non-stop driving)` : ''}`,
    `- Real Round-Trip Transit Distance: ${facts.roundTripTransitKm} km (+ local sightseeing ≈ ${facts.estimatedTotalKm} km TOTAL)`,
    `- Realistic Transit Time One-Way via ${facts.mode}: ${facts.transitDaysOneWay} day(s) each way`,
    `- Minimum Realistic Round-Trip Duration: ${facts.minRoundTripDays} days`,
    `- Estimated Realistic Minimum Budget: ₹${facts.estimatedMinBudget.toLocaleString('en-IN')} INR total`,
  ];

  if (!facts.modePossible) {
    lines.push(`- CRITICAL IMPOSSIBILITY: ${facts.modeInfeasibleReason} Set feasible=false, explain this clearly in mismatchNotice, and switch recommended route/mode to Flight with real flight duration & budget!`);
  } else if (facts.transitDaysOneWay >= 2) {
    const legKm = Math.round(facts.oneWayKm / facts.transitDaysOneWay);
    lines.push(`- MANDATORY MULTI-DAY TRANSIT SCHEDULE (YOU MUST NOT REACH ${facts.destination.name.toUpperCase()} ON DAY 1):`);
    if (facts.stopoverCities.length > 0) {
      lines.push(`  • Outbound stops (~${legKm} km/day):`);
      let prev = facts.origin.name;
      facts.stopoverCities.forEach((s, idx) => {
        lines.push(`    - Day ${idx + 1}: Drive/Travel ${prev} → ${s.name} (~${legKm} km, overnight halt at ${s.name} [${s.lat}, ${s.lng}]) — NOT in ${facts.destination.name}!`);
        prev = s.name;
      });
      lines.push(`    - Day ${facts.transitDaysOneWay}: ${prev} → Arrive ${facts.destination.name} (~${legKm} km, evening check-in & rest).`);
    } else {
      lines.push(`  • Days 1..${facts.transitDaysOneWay}: En-route transit from ${facts.origin.name} to ${facts.destination.name} (~${legKm} km/day). Arrive at ${facts.destination.name} ONLY on Day ${facts.transitDaysOneWay}!`);
    }
    const stayStart = facts.transitDaysOneWay + 1;
    const stayEnd = Math.max(stayStart, effectiveDays - facts.transitDaysOneWay);
    if (stayEnd >= stayStart) {
      lines.push(`  • Days ${stayStart}..${stayEnd}: Local sightseeing & exploration around ${facts.destination.name}.`);
    }
    const retStart = stayEnd + 1;
    lines.push(`  • Days ${retStart}..${effectiveDays}: Return journey from ${facts.destination.name} back to ${facts.origin.name} (${facts.transitDaysOneWay} day(s), ~${legKm} km/day via ${facts.stopoverCities.map(s => s.name).reverse().join(' → ') || 'highway corridor'}).`);
    if (requestedDays < facts.minRoundTripDays) {
      lines.push(`- CRITICAL DAYS MISMATCH: User requested only ${requestedDays} day(s), which is IMPOSSIBLE for a ${facts.oneWayKm} km round-trip by ${facts.mode} (needs ${facts.minRoundTripDays} days minimum). Set feasible=false, recommendedDays=${facts.minRoundTripDays} (or more), and build all ${facts.minRoundTripDays} days honestly!`);
    }
  } else if (facts.oneWayKm > 320 && facts.mode.toLowerCase() !== 'flight') {
    lines.push(`- TRANSIT RULE: One-way journey is ${facts.oneWayKm} km (~${facts.oneWayDriveHours || Math.round(facts.oneWayKm / 50)} hrs). Day 1 is departure from ${facts.origin.name} arriving ${facts.destination.name} by afternoon/evening (${facts.oneWayKm} km), and final day is return journey (${facts.oneWayKm} km). Total distance MUST be >= ${facts.roundTripTransitKm} km.`);
  }

  return lines.join('\n');
}

export interface WaypointInput {
  name: string;
  stopType?: 'destination' | 'sightseeing';
  stayDays?: number;
}

export interface MultiStopLeg {
  from: GeoPoint;
  to: GeoPoint;
  airKm: number;
  roadKm: number | null;
  distanceKm: number;
  transitHours: number;
  transitDays: number;
  modePossible: boolean;
  note: string;
  stopoverCities: Array<{ name: string; lat: number; lng: number; kmFromLegStart: number }>;
}

export interface MultiStopRouteFacts {
  origin: GeoPoint;
  stops: Array<GeoPoint & { stopType: 'destination' | 'sightseeing'; requestedStayDays?: number }>;
  roundTrip: boolean;
  mode: string;
  legs: MultiStopLeg[];
  totalTransitKm: number;
  localSightseeingKm: number;
  estimatedTotalKm: number;
  totalTransitDays: number;
  recommendedStayDays: number;
  minTotalDays: number;
  modePossible: boolean;
  modeInfeasibleReason: string;
  estimatedMinBudget: number;
  chainLabels: string[];
}

function normalizePlaceQuery(raw: string): string {
  return raw
    .trim()
    .replace(/\bdargleing\b/gi, 'Darjeeling')
    .replace(/\bjagnannath\b/gi, 'Jagannath')
    .replace(/\bkolkatta\b/gi, 'Kolkata');
}

async function computeSingleLeg(
  from: GeoPoint,
  to: GeoPoint,
  mode: string
): Promise<MultiStopLeg> {
  const airKm = Math.max(1, Math.round(haversineKm(from.lat, from.lng, to.lat, to.lng)));
  const toLower = to.name.toLowerCase();
  const fromLower = from.name.toLowerCase();
  const isHill = HILL_OR_REMOTE_DESTINATIONS.some(k => toLower.includes(k) || fromLower.includes(k));

  const regionLandConnected = areCountriesLandConnected(from.countryCode, to.countryCode);
  const crossOceanHeuristic =
    regionLandConnected === false ||
    (regionLandConnected === null && airKm > 2400) ||
    STRICT_ISLAND_KEYWORDS.some(k => toLower.includes(k) && !fromLower.includes(k));

  let roadKm: number | null = null;
  let routeCoords: Array<[number, number]> = [];
  let landRoutePossible = !crossOceanHeuristic;

  if (!crossOceanHeuristic && airKm >= 2) {
    try {
      const osrmRes = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=simplified&geometries=geojson`,
        { signal: AbortSignal.timeout(2400) }
      );
      if (osrmRes.ok) {
        const osrmData = await osrmRes.json();
        const r = osrmData.routes?.[0];
        if (r && r.distance > 0) {
          roadKm = Math.round(r.distance / 1000);
          if (Array.isArray(r.geometry?.coordinates)) {
            routeCoords = r.geometry.coordinates;
          }
        } else {
          landRoutePossible = false;
        }
      }
    } catch {
      roadKm = Math.round(airKm * (isHill ? 1.38 : 1.26));
    }
  }

  const lowerMode = mode.toLowerCase();
  let distanceKm = roadKm ?? Math.round(airKm * (isHill ? 1.38 : 1.26));
  let transitHours = Math.max(1, Number((distanceKm / (isHill ? 44 : 55)).toFixed(1)));
  let transitDays = 1;
  let modePossible = true;
  let note = '';

  const crossesIntoNepal =
    (from.countryCode !== 'NP' && to.countryCode === 'NP') ||
    (from.countryCode === 'NP' && to.countryCode !== 'NP');

  if (lowerMode === 'car') {
    if (!landRoutePossible) {
      modePossible = false;
      distanceKm = airKm;
      transitDays = 1;
      transitHours = Math.max(2, Number((airKm / 780).toFixed(1)));
      note = `No continuous road route between ${from.name} and ${to.name}; requires Flight.`;
    } else {
      transitDays = distanceKm <= 360 ? 1 : Math.max(1, Math.ceil(distanceKm / 620));
      if (crossesIntoNepal) {
        note = 'Includes India–Nepal road border crossing (carry valid ID/passport & vehicle Bhansar permit).';
      }
    }
  } else if (lowerMode === 'train') {
    if (!landRoutePossible) {
      modePossible = false;
      distanceKm = airKm;
      transitDays = 1;
      transitHours = Math.max(2, Number((airKm / 780).toFixed(1)));
      note = `No direct rail connection across water/border from ${from.name} to ${to.name}; Flight needed.`;
    } else if (crossesIntoNepal || isHill) {
      distanceKm = Math.round((roadKm ?? airKm * 1.24) * 0.96);
      transitHours = Number((distanceKm / 48 + 3).toFixed(1));
      transitDays = distanceKm <= 420 ? 1 : Math.max(1, Math.ceil(transitHours / 20));
      note = crossesIntoNepal
        ? 'Rail to Indian border hub (e.g. Raxaul / Gorakhpur / NJP) followed by road cab/bus across Nepal border.'
        : 'Rail to nearest broad-gauge station + mountain cab/toy train transfer.';
    } else {
      distanceKm = Math.round((roadKm ?? airKm * 1.22) * 0.94);
      transitHours = Number((distanceKm / 58 + 1).toFixed(1));
      transitDays = distanceKm <= 480 ? 1 : Math.max(1, Math.ceil(transitHours / 22));
    }
  } else if (lowerMode === 'bus') {
    if (!landRoutePossible) {
      modePossible = false;
      distanceKm = airKm;
      transitDays = 1;
      transitHours = Math.max(2, Number((airKm / 780).toFixed(1)));
      note = `No direct bus route from ${from.name} to ${to.name}; requires Flight.`;
    } else {
      transitHours = Number((distanceKm / (isHill ? 38 : 46) + 1.5).toFixed(1));
      transitDays = distanceKm <= 380 ? 1 : Math.max(1, Math.ceil(transitHours / 18));
      if (crossesIntoNepal) {
        note = 'Cross-border coach / shared jeep transfer via Kakarbhitta or Sunauli/Raxaul.';
      }
    }
  } else {
    // Flight (with last-mile cab when destination has no commercial airport like Puri, Darjeeling, Ayodhya/Nepal hills)
    const needsLastMileRoad =
      isHill ||
      toLower.includes('puri') ||
      toLower.includes('jagannath') ||
      fromLower.includes('puri') ||
      fromLower.includes('jagannath');
    distanceKm = airKm + (needsLastMileRoad ? 85 : 25);
    transitHours = Number((airKm / 720 + (needsLastMileRoad ? 3.5 : 2)).toFixed(1));
    transitDays = airKm > 4500 ? 2 : 1;
    if (needsLastMileRoad) {
      note = `Flight to nearest airport + highway/hill cab transfer (~1.5–3 hrs).`;
    }
  }

  const stopoverCities: Array<{ name: string; lat: number; lng: number; kmFromLegStart: number }> = [];
  if (modePossible && transitDays >= 2 && routeCoords.length >= 4 && landRoutePossible) {
    const exclude = new Set<string>([fromLower, toLower]);
    for (let step = 1; step < transitDays; step++) {
      const frac = step / transitDays;
      const idx = Math.min(routeCoords.length - 1, Math.max(0, Math.round((routeCoords.length - 1) * frac)));
      const [lng, lat] = routeCoords[idx];
      const hub = nearestHub(lat, lng, exclude);
      if (hub) {
        exclude.add(hub.name.toLowerCase());
        stopoverCities.push({
          name: hub.name,
          lat: hub.lat,
          lng: hub.lng,
          kmFromLegStart: Math.round(distanceKm * frac),
        });
      }
    }
  }

  return {
    from,
    to,
    airKm,
    roadKm,
    distanceKm,
    transitHours,
    transitDays,
    modePossible,
    note,
    stopoverCities,
  };
}

export async function computeMultiStopRouteFacts(
  originName: string,
  waypoints: WaypointInput[],
  mode: string = 'Car',
  requestedDays: number = 1,
  travelers: number = 2,
  roundTrip: boolean = true
): Promise<MultiStopRouteFacts | null> {
  const cleanOrigin = normalizePlaceQuery(originName || 'Pune');
  const cleanWaypoints = waypoints
    .map((w) => ({
      name: normalizePlaceQuery(w.name),
      stopType: w.stopType === 'sightseeing' ? ('sightseeing' as const) : ('destination' as const),
      stayDays: typeof w.stayDays === 'number' && w.stayDays > 0 ? Math.round(w.stayDays) : undefined,
    }))
    .filter((w) => w.name.length > 0);

  if (cleanWaypoints.length === 0) return null;

  const [originPt, ...stopPts] = await Promise.all([
    geocodePlace(cleanOrigin),
    ...cleanWaypoints.map((w) => geocodePlace(w.name)),
  ]);

  if (!originPt) return null;

  const resolvedStops: Array<
    GeoPoint & { stopType: 'destination' | 'sightseeing'; requestedStayDays?: number }
  > = [];

  for (let i = 0; i < cleanWaypoints.length; i++) {
    const geo = stopPts[i];
    if (!geo) continue;
    resolvedStops.push({
      ...geo,
      // Preserve user's explicit landmark label when they entered a temple/sight name
      name:
        cleanWaypoints[i].name.toLowerCase().includes('temple') ||
        cleanWaypoints[i].name.toLowerCase().includes('mandir')
          ? `${cleanWaypoints[i].name}${
              geo.name && !cleanWaypoints[i].name.toLowerCase().includes(geo.name.split(',')[0].toLowerCase())
                ? ` (${geo.name.split(',')[0]})`
                : ''
            }`
          : geo.name || cleanWaypoints[i].name,
      stopType: cleanWaypoints[i].stopType,
      requestedStayDays: cleanWaypoints[i].stayDays,
    });
  }

  if (resolvedStops.length === 0) return null;

  const normMode = (mode || 'Car').trim();
  const chain: GeoPoint[] = [originPt, ...resolvedStops, ...(roundTrip ? [originPt] : [])];

  const legs = await Promise.all(
    chain.slice(0, -1).map((fromPt, idx) => computeSingleLeg(fromPt, chain[idx + 1], normMode))
  );

  const totalTransitKm = legs.reduce((s, l) => s + l.distanceKm, 0);
  const totalTransitDays = legs.reduce((s, l) => s + l.transitDays, 0);
  const recommendedStayDays = resolvedStops.reduce((s, st) => {
    if (st.requestedStayDays) return s + st.requestedStayDays;
    return s + (st.stopType === 'sightseeing' ? 1 : 2);
  }, 0);

  // Note: arrival afternoon + next day exploration can overlap on short stops, so true realistic floor:
  const minTotalDays = Math.max(
    resolvedStops.length + (roundTrip ? 2 : 1),
    totalTransitDays + Math.max(resolvedStops.length, Math.round(recommendedStayDays * 0.65))
  );

  const effectiveDays = Math.max(requestedDays || minTotalDays, minTotalDays);
  const localSightseeingKm = resolvedStops.length * 45;
  const estimatedTotalKm = totalTransitKm + localSightseeingKm;

  const infeasibleLeg = legs.find((l) => !l.modePossible);
  const modePossible = !infeasibleLeg;
  const modeInfeasibleReason = infeasibleLeg ? infeasibleLeg.note : '';

  const safeTravelers = Math.max(1, travelers || 2);
  const roomsNeeded = Math.ceil(safeTravelers / 2);
  const stayPerDay = roomsNeeded * 1800;
  const foodPerDay = safeTravelers * 700;
  const lowerMode = normMode.toLowerCase();

  let transportMinCost = 0;
  if (lowerMode === 'car') {
    transportMinCost = Math.round(estimatedTotalKm * 9 + (resolvedStops.some((s) => s.countryCode === 'NP') ? 4500 : 0));
  } else if (lowerMode === 'train') {
    transportMinCost = Math.round(totalTransitKm * 1.45 * safeTravelers + 3500);
  } else if (lowerMode === 'bus') {
    transportMinCost = Math.round(totalTransitKm * 1.75 * safeTravelers + 2500);
  } else {
    transportMinCost = Math.round(legs.length * 5200 * safeTravelers + 4000);
  }

  const estimatedMinBudget = Math.round(
    transportMinCost + Math.max(1, effectiveDays - 1) * stayPerDay + effectiveDays * foodPerDay
  );

  return {
    origin: originPt,
    stops: resolvedStops,
    roundTrip,
    mode: normMode,
    legs,
    totalTransitKm,
    localSightseeingKm,
    estimatedTotalKm,
    totalTransitDays,
    recommendedStayDays,
    minTotalDays,
    modePossible,
    modeInfeasibleReason,
    estimatedMinBudget,
    chainLabels: chain.map((c) => c.name),
  };
}

export function formatMultiStopRouteFactsForPrompt(
  facts: MultiStopRouteFacts,
  requestedDays: number
): string {
  const effectiveDays = Math.max(requestedDays, facts.minTotalDays);
  const lines: string[] = [
    `VERIFIED MULTI-STOP CIRCUIT GEOGRAPHIC & ROUTING DATA (FOLLOW THIS EXACT WAYPOINT SEQUENCE & USE REAL NUMBERS):`,
    `- Full Ordered Route Chain: ${facts.chainLabels.join(' → ')}`,
    `- Total Real Transit Distance Across All ${facts.legs.length} Legs: ${facts.totalTransitKm.toLocaleString('en-IN')} km (+ ~${facts.localSightseeingKm} km local sightseeing = ${facts.estimatedTotalKm.toLocaleString('en-IN')} km TOTAL)`,
    `- Travel Mode: ${facts.mode}`,
    `- Realistic Minimum Days Required for This Multi-Stop Circuit: ${facts.minTotalDays} days (traveler requested ${requestedDays} days)`,
    `- Realistic Minimum INR Budget: ₹${facts.estimatedMinBudget.toLocaleString('en-IN')} INR total`,
    `- ORDERED LEG-BY-LEG BREAKDOWN (MUST BE FOLLOWED IN EXACT ORDER):`,
  ];

  facts.legs.forEach((leg, idx) => {
    const haltNames = leg.stopoverCities.map((s) => s.name).join(' → ');
    const roleTag =
      idx < facts.stops.length
        ? facts.stops[idx].stopType === 'sightseeing'
          ? ' [Sightseeing & Transit Stop]'
          : ' [Main Destination]'
        : ' [Return Home]';
    lines.push(
      `  ${idx + 1}. ${leg.from.name} → ${leg.to.name}${roleTag}: ~${leg.distanceKm.toLocaleString('en-IN')} km (~${leg.transitHours} hrs, ~${leg.transitDays} transit day(s))` +
        (haltNames ? ` via en-route halts: ${haltNames}` : '') +
        (leg.note ? ` | Note: ${leg.note}` : '') +
        ` | Coords: [${leg.from.lat.toFixed(4)}, ${leg.from.lng.toFixed(4)}] -> [${leg.to.lat.toFixed(4)}, ${leg.to.lng.toFixed(4)}]`
    );
  });

  if (!facts.modePossible) {
    lines.push(
      `- CRITICAL IMPOSSIBILITY: ${facts.modeInfeasibleReason} Set feasible=false, explain clearly in mismatchNotice, and suggest realistic Flight + local cab leg!`
    );
  }
  if (requestedDays < facts.minTotalDays) {
    lines.push(
      `- CRITICAL DAYS MISMATCH: User requested ${requestedDays} day(s), which is IMPOSSIBLE to cover ${facts.chainLabels.join(' → ')} (~${facts.estimatedTotalKm.toLocaleString('en-IN')} km total). Set feasible=false, explain the exact shortfall in mismatchNotice, set recommendedDays=${facts.minTotalDays} (or more if needed), and generate all ${effectiveDays} sequential days covering every stop in exact order!`
    );
  }

  lines.push(
    `- MANDATORY RULE: Visit EVERY stop in the exact chain (${facts.chainLabels.join(' → ')}) without skipping any stop or jumping out of geographic order.`
  );

  return lines.join('\n');
}
