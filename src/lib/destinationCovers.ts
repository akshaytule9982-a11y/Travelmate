import kedarnathImg from '../assets/images/trip_kedarnath_1795615913987.jpg'
import ladakhImg from '../assets/images/trip_ladakh_1795615914078.jpg'
import goaImg from '../assets/images/trip_goa_1795615915111.jpg'
import tokyoImg from '../assets/images/trip_tokyo_1795615914985.jpg'
import dubaiImg from '../assets/images/trip_dubai_1795615915499.jpg'
import swissImg from '../assets/images/trip_swiss_1795615915961.jpg'
import amalfiImg from '../assets/images/trip_amalfi_1795615917154.jpg'
import defaultMountainImg from '../assets/images/profile_mountain_cover_1795272258858.jpg'

export const DESTINATION_COVERS = {
  kedarnath: kedarnathImg,
  ladakh: ladakhImg,
  goa: goaImg,
  tokyo: tokyoImg,
  dubai: dubaiImg,
  swiss: swissImg,
  amalfi: amalfiImg,
  defaultMountain: defaultMountainImg,
} as const

export const PROFILE_BANNER_PRESETS: Array<{ label: string; url: string }> = [
  { label: 'Himalayan Sunrise', url: defaultMountainImg },
  { label: 'Kedarnath', url: kedarnathImg },
  { label: 'Ladakh Lake', url: ladakhImg },
  { label: 'Goa Coast', url: goaImg },
  { label: 'Japan Autumn', url: tokyoImg },
  { label: 'Dubai Skyline', url: dubaiImg },
  { label: 'Swiss Alps', url: swissImg },
  { label: 'Amalfi Coast', url: amalfiImg },
]

export function resolveTripCoverImage(trip: any): string {
  const id = String(trip?.id || '').toLowerCase()
  const blob = [
    id,
    trip?.title,
    trip?.name,
    trip?.destination,
    trip?.stateOrRegion,
    trip?.country,
    trip?.route,
    Array.isArray(trip?.tags) ? trip.tags.join(' ') : '',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  // Direct destination & keyword matching for iconic local photography
  if (/\b(kedarnath|garhwal|haridwar|guptkashi|badrinath|uttarakhand|rishikesh)\b/.test(blob)) {
    return kedarnathImg
  }
  if (/\b(ladakh|leh|pangong|nubra|khardung|manali|spiti|himachal|kashmir|shimla)\b/.test(blob)) {
    return ladakhImg
  }
  if (/\b(goa|panaji|palolem|anjuna|calangute|kokan|konkan|andaman|kerala|varkala|bali|phuket|thailand|beach|coastal)\b/.test(blob)) {
    return goaImg
  }
  if (/\b(tokyo|kyoto|fuji|osaka|nara|japan|shinjuku|fushimi|shinkansen)\b/.test(blob)) {
    return tokyoImg
  }
  if (/\b(dubai|abu dhabi|uae|united arab emirates|burj|marina|lahbab|doha|qatar)\b/.test(blob)) {
    return dubaiImg
  }
  if (/\b(swiss|switzerland|zermatt|lauterbrunnen|interlaken|jungfrau|matterhorn|grindelwald|zurich|alps|alpine)\b/.test(blob)) {
    return swissImg
  }
  if (/\b(amalfi|positano|capri|ravello|naples|italy|campania|mediterranean|santorini|greece|cote d'azur|nice)\b/.test(blob)) {
    return amalfiImg
  }

  // Keep user-supplied non-Unsplash local or custom URLs if present
  const existing = String(trip?.cover_url || trip?.coverImage || '').trim()
  if (existing && !existing.includes('images.unsplash.com')) {
    return existing
  }

  return defaultMountainImg
}
