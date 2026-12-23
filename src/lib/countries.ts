export interface CountryInfo {
  name: string
  code: string
  flag: string
}

export const COUNTRY_CATALOG: CountryInfo[] = [
  { name: 'India', code: 'IN', flag: '🇮🇳' },
  { name: 'Japan', code: 'JP', flag: '🇯🇵' },
  { name: 'United Arab Emirates', code: 'AE', flag: '🇦🇪' },
  { name: 'Switzerland', code: 'CH', flag: '🇨🇭' },
  { name: 'Italy', code: 'IT', flag: '🇮🇹' },
  { name: 'France', code: 'FR', flag: '🇫🇷' },
  { name: 'Thailand', code: 'TH', flag: '🇹🇭' },
  { name: 'Indonesia', code: 'ID', flag: '🇮🇩' },
  { name: 'United Kingdom', code: 'GB', flag: '🇬🇧' },
  { name: 'United States', code: 'US', flag: '🇺🇸' },
  { name: 'Singapore', code: 'SG', flag: '🇸🇬' },
  { name: 'Vietnam', code: 'VN', flag: '🇻🇳' },
  { name: 'Australia', code: 'AU', flag: '🇦🇺' },
  { name: 'Spain', code: 'ES', flag: '🇪🇸' },
  { name: 'Germany', code: 'DE', flag: '🇩🇪' },
  { name: 'Greece', code: 'GR', flag: '🇬🇷' },
  { name: 'Turkey', code: 'TR', flag: '🇹🇷' },
  { name: 'South Korea', code: 'KR', flag: '🇰🇷' },
  { name: 'Maldives', code: 'MV', flag: '🇲🇻' },
  { name: 'Nepal', code: 'NP', flag: '🇳🇵' },
  { name: 'Sri Lanka', code: 'LK', flag: '🇱🇰' },
  { name: 'Bhutan', code: 'BT', flag: '🇧🇹' },
  { name: 'Canada', code: 'CA', flag: '🇨🇦' },
  { name: 'Brazil', code: 'BR', flag: '🇧🇷' },
  { name: 'Egypt', code: 'EG', flag: '🇪🇬' },
  { name: 'Netherlands', code: 'NL', flag: '🇳🇱' },
  { name: 'Portugal', code: 'PT', flag: '🇵🇹' },
  { name: 'Austria', code: 'AT', flag: '🇦🇹' },
  { name: 'Norway', code: 'NO', flag: '🇳🇴' },
  { name: 'Iceland', code: 'IS', flag: '🇮🇸' },
  { name: 'New Zealand', code: 'NZ', flag: '🇳🇿' },
  { name: 'Malaysia', code: 'MY', flag: '🇲🇾' },
  { name: 'Morocco', code: 'MA', flag: '🇲🇦' },
  { name: 'Peru', code: 'PE', flag: '🇵🇪' },
  { name: 'Mexico', code: 'MX', flag: '🇲🇽' },
  { name: 'Kenya', code: 'KE', flag: '🇰🇪' },
  { name: 'South Africa', code: 'ZA', flag: '🇿🇦' },
  { name: 'Qatar', code: 'QA', flag: '🇶🇦' },
  { name: 'Oman', code: 'OM', flag: '🇴🇲' },
  { name: 'Saudi Arabia', code: 'SA', flag: '🇸🇦' },
  { name: 'China', code: 'CN', flag: '🇨🇳' },
  { name: 'Philippines', code: 'PH', flag: '🇵🇭' },
  { name: 'Croatia', code: 'HR', flag: '🇭🇷' },
  { name: 'Sweden', code: 'SE', flag: '🇸🇪' },
  { name: 'Denmark', code: 'DK', flag: '🇩🇰' },
  { name: 'Finland', code: 'FI', flag: '🇫🇮' },
  { name: 'Ireland', code: 'IE', flag: '🇮🇪' },
  { name: 'Argentina', code: 'AR', flag: '🇦🇷' },
  { name: 'Russia', code: 'RU', flag: '🇷🇺' },
  { name: 'Colombia', code: 'CO', flag: '🇨🇴' },
  { name: 'Chile', code: 'CL', flag: '🇨🇱' },
  { name: 'Nigeria', code: 'NG', flag: '🇳🇬' },
  { name: 'Czechia', code: 'CZ', flag: '🇨🇿' },
  { name: 'Hungary', code: 'HU', flag: '🇭🇺' },
  { name: 'Azerbaijan', code: 'AZ', flag: '🇦🇿' },
  { name: 'Georgia', code: 'GE', flag: '🇬🇪' },
]

// Curated World Tour Showcase List (shown in Profile Countries grid)
export const WORLD_TOUR_NAMES = [
  'India',
  'Japan',
  'United Arab Emirates',
  'Switzerland',
  'Italy',
  'France',
  'Thailand',
  'Indonesia',
  'United Kingdom',
  'United States',
  'Singapore',
  'Vietnam',
  'Australia',
  'Spain',
  'Germany',
  'Greece',
  'Turkey',
  'South Korea',
  'Maldives',
  'Nepal',
  'Egypt',
  'Norway',
  'Iceland',
  'New Zealand',
]

const COUNTRY_ALIASES: Record<string, string> = {
  uae: 'United Arab Emirates',
  'united arab emirates': 'United Arab Emirates',
  dubai: 'United Arab Emirates',
  'abu dhabi': 'United Arab Emirates',
  uk: 'United Kingdom',
  'united kingdom': 'United Kingdom',
  england: 'United Kingdom',
  britain: 'United Kingdom',
  usa: 'United States',
  us: 'United States',
  'united states': 'United States',
  america: 'United States',
  korea: 'South Korea',
  'south korea': 'South Korea',
  bali: 'Indonesia',
  newzland: 'New Zealand',
  newzealand: 'New Zealand',
  'new zeland': 'New Zealand',
  africa: 'Africa',
}

const KEYWORD_COUNTRY_RULES: Array<[RegExp, string]> = [
  [/\b(tokyo|kyoto|osaka|japan|fuji|sapporo|hiroshima)\b/i, 'Japan'],
  [/\b(dubai|abu dhabi|uae|sharjah|united arab emirates)\b/i, 'United Arab Emirates'],
  [/\b(swiss|switzerland|zermatt|zurich|interlaken|lauterbrunnen|geneva|lucerne)\b/i, 'Switzerland'],
  [/\b(italy|amalfi|rome|positano|naples|capri|venice|milan|florence|tuscany)\b/i, 'Italy'],
  [/\b(france|paris|nice|lyon|cannes|chamonix)\b/i, 'France'],
  [/\b(thailand|bangkok|phuket|krabi|chiang mai|pattaya)\b/i, 'Thailand'],
  [/\b(bali|indonesia|jakarta|ubud|lombok)\b/i, 'Indonesia'],
  [/\b(london|edinburgh|manchester|uk|united kingdom|scotland)\b/i, 'United Kingdom'],
  [/\b(new york|los angeles|san francisco|chicago|miami|las vegas|hawaii|usa|united states)\b/i, 'United States'],
  [/\b(singapore|sentosa|marina bay)\b/i, 'Singapore'],
  [/\b(vietnam|hanoi|ho chi minh|da nang|ha long)\b/i, 'Vietnam'],
  [/\b(australia|sydney|melbourne|brisbane|perth|gold coast)\b/i, 'Australia'],
  [/\b(spain|barcelona|madrid|seville|ibiza|granada)\b/i, 'Spain'],
  [/\b(germany|berlin|munich|frankfurt|hamburg)\b/i, 'Germany'],
  [/\b(greece|athens|santorini|mykonos|crete)\b/i, 'Greece'],
  [/\b(turkey|istanbul|cappadocia|antalya|izmir)\b/i, 'Turkey'],
  [/\b(south korea|seoul|busan|jeju)\b/i, 'South Korea'],
  [/\b(maldives|male|maafushi)\b/i, 'Maldives'],
  [/\b(nepal|kathmandu|pokhara|everest|annapurna)\b/i, 'Nepal'],
  [/\b(sri lanka|colombo|kandy|galle|ella)\b/i, 'Sri Lanka'],
  [/\b(bhutan|paro|thimphu)\b/i, 'Bhutan'],
  [/\b(canada|toronto|vancouver|banff|montreal)\b/i, 'Canada'],
  [/\b(brazil|rio|sao paulo)\b/i, 'Brazil'],
  [/\b(egypt|cairo|giza|luxor|aswan)\b/i, 'Egypt'],
  [/\b(netherlands|amsterdam|rotterdam)\b/i, 'Netherlands'],
  [/\b(portugal|lisbon|porto|algarve)\b/i, 'Portugal'],
  [/\b(austria|vienna|salzburg|innsbruck)\b/i, 'Austria'],
  [/\b(norway|oslo|bergen|tromso|lofoten)\b/i, 'Norway'],
  [/\b(iceland|reykjavik|vik)\b/i, 'Iceland'],
  [/\b(new\s?z[ea]{0,2}land|queenstown|auckland|wellington|rotorua)\b/i, 'New Zealand'],
  [/\b(malaysia|kuala lumpur|langkawi|penang)\b/i, 'Malaysia'],
  [/\b(morocco|marrakech|casablanca|fes|chefchaouen)\b/i, 'Morocco'],
  [/\b(peru|lima|cusco|machu picchu)\b/i, 'Peru'],
  [/\b(mexico|cancun|tulum|mexico city)\b/i, 'Mexico'],
  [/\b(kenya|nairobi|maasai mara)\b/i, 'Kenya'],
  [/\b(south africa|cape town|johannesburg)\b/i, 'South Africa'],
  [/\b(qatar|doha)\b/i, 'Qatar'],
  [/\b(oman|muscat)\b/i, 'Oman'],
  [/\b(saudi arabia|riyadh|jeddah|alula)\b/i, 'Saudi Arabia'],
  [/\b(china|beijing|shanghai)\b/i, 'China'],
  [/\b(philippines|manila|palawan|boracay)\b/i, 'Philippines'],
  [/\b(croatia|dubrovnik|split|zagreb)\b/i, 'Croatia'],
  [/\b(sweden|stockholm)\b/i, 'Sweden'],
  [/\b(denmark|copenhagen)\b/i, 'Denmark'],
  [/\b(finland|helsinki|lapland|rovaniemi)\b/i, 'Finland'],
  [/\b(ireland|dublin|galway)\b/i, 'Ireland'],
  [/\b(argentina|buenos aires|patagonia)\b/i, 'Argentina'],
  [/\b(russia|moscow|st petersburg)\b/i, 'Russia'],
  [/\b(colombia|bogota|medellin|cartagena)\b/i, 'Colombia'],
  [/\b(chile|santiago|atacama)\b/i, 'Chile'],
  [/\b(nigeria|lagos|abuja)\b/i, 'Nigeria'],
  [/\b(czech|czechia|prague)\b/i, 'Czechia'],
  [/\b(hungary|budapest)\b/i, 'Hungary'],
  [/\b(azerbaijan|baku)\b/i, 'Azerbaijan'],
  [/\b(georgia|tbilisi|batumi)\b/i, 'Georgia'],
  [/\b(africa|serengeti|kilimanjaro|zanzibar|tanzania|namibia)\b/i, 'Africa'],
]

const INDIA_STATE_RULES: Array<[RegExp, string]> = [
  [/\b(kedarnath|badrinath|uttarakhand|rishikesh|haridwar|mussoorie|nainital|guptkashi|dehradun|auli|garhwal)\b/i, 'Uttarakhand'],
  [/\b(ladakh|leh|pangong|nubra|khardung|zanskar)\b/i, 'Ladakh'],
  [/\b(goa|panaji|palolem|anjuna|calangute|baga|vagator)\b/i, 'Goa'],
  [/\b(himachal|manali|shimla|spiti|kasol|dharamshala|mcleodganj|dalhousie|jispa|rohtang)\b/i, 'Himachal Pradesh'],
  [/\b(kashmir|srinagar|gulmarg|pahalgam|sonamarg|jammu)\b/i, 'Jammu & Kashmir'],
  [/\b(kerala|munnar|kochi|alleppey|varkala|wayanad|kovalam)\b/i, 'Kerala'],
  [/\b(rajasthan|jaipur|udaipur|jodhpur|jaisalmer|pushkar|mount abu)\b/i, 'Rajasthan'],
  [/\b(maharashtra|mumbai|pune|lonavala|mahabaleshwar|nashik|aurangabad|alibaug|matheran|konkan|kokan)\b/i, 'Maharashtra'],
  [/\b(karnataka|bengaluru|bangalore|coorg|hampi|mysore|mysuru|chikmagalur|gokarna)\b/i, 'Karnataka'],
  [/\b(tamil nadu|chennai|ooty|kodaikanal|madurai|rameshwaram|pondicherry|kanyakumari)\b/i, 'Tamil Nadu'],
  [/\b(uttar pradesh|varanasi|agra|lucknow|ayodhya|mathura|vrindavan)\b/i, 'Uttar Pradesh'],
  [/\b(sikkim|gangtok|lachung|pelling)\b/i, 'Sikkim'],
  [/\b(west bengal|darjeeling|kolkata|kalimpong|sundarbans)\b/i, 'West Bengal'],
  [/\b(assam|guwahati|kaziranga|majuli)\b/i, 'Assam'],
  [/\b(meghalaya|shillong|cherrapunji|dawki)\b/i, 'Meghalaya'],
  [/\b(arunachal|tawang|ziro)\b/i, 'Arunachal Pradesh'],
  [/\b(gujarat|ahmedabad|kutch|dwarka|somnath|gir)\b/i, 'Gujarat'],
  [/\b(madhya pradesh|bhopal|indore|ujjain|khajuraho)\b/i, 'Madhya Pradesh'],
  [/\b(punjab|amritsar|chandigarh)\b/i, 'Punjab'],
  [/\b(andaman|havelock|port blair|nicobar)\b/i, 'Andaman & Nicobar'],
]

export function normalizeCountryName(raw?: string): string {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  const lower = trimmed.toLowerCase()
  if (COUNTRY_ALIASES[lower]) return COUNTRY_ALIASES[lower]
  const catalogMatch = COUNTRY_CATALOG.find((c) => c.name.toLowerCase() === lower)
  if (catalogMatch) return catalogMatch.name
  return trimmed
}

export function inferCountryFromTrip(trip: any): string {
  const blob = `${trip?.country || ''} ${trip?.destination || ''} ${trip?.title || ''} ${trip?.name || ''} ${trip?.stateOrRegion || ''}`
  for (const [pattern, country] of KEYWORD_COUNTRY_RULES) {
    if (pattern.test(blob)) return country
  }

  const explicit = normalizeCountryName(trip?.country)
  if (explicit) return explicit

  return 'India'
}

export function getCountryInfo(countryName: string): CountryInfo {
  const canonical = normalizeCountryName(countryName)
  const found = COUNTRY_CATALOG.find((c) => c.name.toLowerCase() === canonical.toLowerCase())
  if (found) return found
  if (canonical.toLowerCase() === 'africa') {
    return { name: 'Africa', code: 'AF', flag: '🌍' }
  }
  return {
    name: canonical || 'Unknown',
    code: canonical.slice(0, 2).toUpperCase(),
    flag: '🏳️',
  }
}

function cleanDestinationFragment(raw: string): string {
  let cleaned = String(raw || '').trim()
  if (!cleaned) return ''
  // Strip patterns like "Plan trip to Africa", "Trip to Japan", "Pune to New Zealand"
  cleaned = cleaned.replace(/^(?:plan\s+(?:a\s+)?trip\s+to|trip\s+to|journey\s+to|visit\s+to)\s+/i, '')
  const toMatch = cleaned.match(/^.+\s+to\s+(.+)$/i)
  if (toMatch?.[1]) {
    cleaned = toMatch[1].trim()
  }
  const arrowParts = cleaned.split('→').map((s) => s.trim()).filter(Boolean)
  if (arrowParts.length > 1) {
    cleaned = arrowParts[arrowParts.length - 1]
  }
  return cleaned.split(',')[0].split(':')[0].trim()
}

export function getVisitedStateOrCountry(trip: any): {
  title: string
  subtitle: string
  flag: string
} {
  const inferredCountry = inferCountryFromTrip(trip)
  const countryInfo = getCountryInfo(inferredCountry)
  const searchBlob = `${trip?.stateOrRegion || ''} ${trip?.state || ''} ${trip?.destination || ''} ${trip?.title || ''} ${trip?.name || ''}`

  if (countryInfo.name === 'India') {
    // Prefer Indian state name (e.g. Uttarakhand, Ladakh, Goa, Kerala, Maharashtra)
    const explicitState = String(trip?.stateOrRegion || trip?.state || '').trim()
    for (const [pattern, stateName] of INDIA_STATE_RULES) {
      if (pattern.test(searchBlob)) {
        return {
          title: stateName,
          subtitle: 'India',
          flag: countryInfo.flag,
        }
      }
    }
    if (explicitState && explicitState.toLowerCase() !== 'india') {
      return {
        title: explicitState,
        subtitle: 'India',
        flag: countryInfo.flag,
      }
    }
    const cleanedDest = cleanDestinationFragment(trip?.destination || trip?.title || '')
    return {
      title: cleanedDest && cleanedDest.toLowerCase() !== 'india' ? cleanedDest : 'India',
      subtitle: 'India',
      flag: countryInfo.flag,
    }
  }

  // Check if any known country rule matched cleanly
  for (const [pattern, countryName] of KEYWORD_COUNTRY_RULES) {
    if (pattern.test(searchBlob)) {
      const info = getCountryInfo(countryName)
      return {
        title: info.name,
        subtitle: info.name,
        flag: info.flag,
      }
    }
  }

  return {
    title: countryInfo.name,
    subtitle: countryInfo.name,
    flag: countryInfo.flag,
  }
}

export function buildWorldTourCountries(visitedNames: string[]): Array<CountryInfo & { visited: boolean }> {
  const visitedSet = new Set(visitedNames.map((n) => normalizeCountryName(n).toLowerCase()).filter(Boolean))
  const seen = new Set<string>()
  const result: Array<CountryInfo & { visited: boolean }> = []

  // First include visited countries in order of visit / world list
  for (const name of visitedNames) {
    const info = getCountryInfo(name)
    const key = info.name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ ...info, visited: true })
  }

  // Then include remaining world tour countries
  for (const name of WORLD_TOUR_NAMES) {
    const info = getCountryInfo(name)
    const key = info.name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ ...info, visited: visitedSet.has(key) })
  }

  return result
}
