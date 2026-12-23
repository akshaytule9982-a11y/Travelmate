import { auth } from '../lib/firebase'
import { loadTripPhotos } from '../components/TripPhotosTab'
import { BUILT_IN_SOUNDSCAPES, loadTripAudioBlob, saveTripAudioBlob } from './journalAudio'
import {
  AspectMode,
  DEFAULT_MUSIC,
  DEFAULT_OVERLAYS,
  DEFAULT_VISUALS,
  FilmGrade,
  JournalProject,
  JournalScene,
  MotionPreset,
  MusicTrackConfig,
  TransitionStyle,
  normalizeJournalProject
} from './journalTypes'

export const JOURNAL_STORAGE_PREFIX = 'travelmate_digital_journal_v1_'
export const AUTO_JOURNAL_INDEX_KEY = 'travelmate_auto_journal_index_v1'
const pendingAudioHydrations = new Set<string>()

export function getJournalStorageKey(tripId: string): string {
  return `${JOURNAL_STORAGE_PREFIX}${tripId}`
}

export interface UserBehaviorProfile {
  preferredLang: string
  preferredGrade: FilmGrade
  preferredTransition: TransitionStyle
  preferredAspect: AspectMode
  travelAiKeywords: string[]
  favoriteArtists: string[]
  recentAiTopic: string
}

const KNOWN_LANG_KEYWORDS: { lang: string; patterns: RegExp }[] = [
  { lang: 'punjabi', patterns: /\b(punjabi|diljit|ap dhillon|karan aujla|alfaaz|sidhu|shubh)\b/i },
  { lang: 'hindi', patterns: /\b(hindi|bollywood|arijit|shreya|pritam|jubin|darshan|kishore|lata)\b/i },
  { lang: 'tamil', patterns: /\b(tamil|anirudh|kollywood|ar rahman|vijay|chennai)\b/i },
  { lang: 'telugu', patterns: /\b(telugu|tollywood|dsp|thaman|hyderabad)\b/i },
  { lang: 'marathi', patterns: /\b(marathi|ajay atul|pune|mumbai|sairat)\b/i },
  { lang: 'korean', patterns: /\b(korean|kpop|k-pop|seoul|bts|blackpink|ost)\b/i },
  { lang: 'japanese', patterns: /\b(japanese|jpop|j-pop|tokyo|kyoto|anime|city pop|yoasobi)\b/i },
  { lang: 'spanish', patterns: /\b(spanish|latin|spain|barcelona|madrid|reggaeton|bad bunny)\b/i },
  { lang: 'french', patterns: /\b(french|paris|chanson|france|nice)\b/i },
  { lang: 'arabic', patterns: /\b(arabic|dubai|abu dhabi|habibi|oud|desert)\b/i },
  { lang: 'english', patterns: /\b(english|indie|folk|pop|road trip|acoustic|alan walker|ed sheeran|coldplay)\b/i }
]

function normalizeId(val: any): string {
  return String(val || 'trip')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
}

function getCanonicalTripId(trip: any): string {
  return String(trip?.id || trip?.destination || trip?.title || 'trip').trim() || 'trip'
}

function readSavedNoteForTrip(trip: any): string {
  const tripId = getCanonicalTripId(trip)
  const normId = normalizeId(trip?.id || trip?.destination || trip?.title)
  try {
    return (
      localStorage.getItem(`travelmate_trip_notes_${tripId}`) ||
      localStorage.getItem(`travelmate_trip_notes_${normId}`) ||
      (typeof trip?.notes === 'string' ? trip.notes : '') ||
      ''
    ).trim()
  } catch {
    return typeof trip?.notes === 'string' ? trip.notes.trim() : ''
  }
}

function readVisitedWeatherForTrip(trip: any): Record<string, any> {
  if (trip?.visitedWeather && typeof trip.visitedWeather === 'object') {
    return trip.visitedWeather
  }
  const tripId = getCanonicalTripId(trip)
  const normId = normalizeId(tripId)
  try {
    const raw =
      localStorage.getItem(`travelmate_visited_weather_${tripId}`) ||
      localStorage.getItem(`travelmate_visited_weather_${normId}`)
    const parsed = raw ? JSON.parse(raw) : null
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function getTripDaysCountSafe(trip: any): number {
  if (typeof trip?.daysCount === 'number' && trip.daysCount > 0) return trip.daysCount
  if (typeof trip?.durationDays === 'number' && trip.durationDays > 0) return trip.durationDays
  if (typeof trip?.duration_days === 'number' && trip.duration_days > 0) return trip.duration_days
  if (Array.isArray(trip?.itinerary) && trip.itinerary.length > 0) return trip.itinerary.length
  if (Array.isArray(trip?.days) && trip.days.length > 0) return trip.days.length
  return 1
}

export function buildSmartStoryTitle(trip: any): string {
  const explicitTitle = String(trip?.title || '').trim()
  const dest = String(trip?.destination || trip?.name || '').trim()
  if (explicitTitle && explicitTitle.toLowerCase() !== dest.toLowerCase()) {
    return explicitTitle
  }
  const daysCount = getTripDaysCountSafe(trip)
  const origin = String(trip?.origin || '').trim()
  if (origin && dest && origin.toLowerCase() !== dest.toLowerCase()) {
    return `${origin} to ${dest}`
  }
  if (dest) {
    return daysCount > 1 ? `${dest} · ${daysCount}-Day Chronicle` : `${dest} Chronicle`
  }
  return explicitTitle || 'Travel Chronicle'
}

export function buildSmartJournalSummary(trip: any, savedMainNote = ''): string {
  if (savedMainNote.trim()) return savedMainNote.trim()

  const explicitDesc = String(trip?.description || '').trim()
  if (explicitDesc && explicitDesc.length >= 24) return explicitDesc

  const dest = String(trip?.destination || trip?.name || trip?.title || 'the open road').trim()
  const country = String(trip?.country || '').trim()
  const daysCount = getTripDaysCountSafe(trip)
  const distKm = Number(trip?.totalDistanceKm || trip?.total_distance_km || 0)
  const route = String(trip?.routeSummary || trip?.route || '').trim()

  const stops: any[] = Array.isArray(trip?.stops) ? trip.stops : []
  const stopNames = stops
    .map(s => String(s?.name || '').trim())
    .filter(Boolean)
    .slice(0, 3)

  const visitedWeather = readVisitedWeatherForTrip(trip)
  const weatherEntries = Object.values(visitedWeather).filter(
    (w: any) => w && typeof w === 'object' && (w.condition || w.tempC !== undefined)
  ) as any[]

  const parts: string[] = []
  const placeLabel =
    country && !dest.toLowerCase().includes(country.toLowerCase()) ? `${dest}, ${country}` : dest

  parts.push(
    daysCount > 1
      ? `A ${daysCount}-day journey through ${placeLabel}`
      : `A memorable journey to ${placeLabel}`
  )

  if (route && route.toLowerCase() !== dest.toLowerCase()) {
    parts.push(`tracing ${route}`)
  } else if (stopNames.length > 0) {
    parts.push(`capturing highlights across ${stopNames.join(', ')}`)
  }

  let sentence = parts.join(', ') + '.'

  const details: string[] = []
  if (Number.isFinite(distKm) && distKm > 0) {
    details.push(`${Math.round(distKm).toLocaleString('en-IN')} km covered`)
  }
  if (weatherEntries.length > 0) {
    const firstW = weatherEntries[0]
    const wText = [firstW.condition, firstW.tempC !== undefined ? `${Math.round(firstW.tempC)}°C` : '']
      .filter(Boolean)
      .join(' ')
    if (wText) details.push(`skies marked by ${wText.toLowerCase()}`)
  }
  if (trip?.mode) {
    details.push(`${String(trip.mode).toLowerCase()} pace`)
  }

  if (details.length > 0) {
    sentence += ` ${details.join(' · ')}.`
  }

  return explicitDesc || sentence
}

export function gatherJourneyPhotos(trip: any): string[] {
  const tripId = String(trip?.id || trip?.destination || 'trip')
  const normId = normalizeId(trip?.id || trip?.destination || trip?.title)

  const userSaved = [
    ...loadTripPhotos(tripId),
    ...(normId !== tripId ? loadTripPhotos(normId) : [])
  ]
    .map(p => p?.url)
    .filter((u): u is string => typeof u === 'string' && u.length > 0)

  const inlineTripPhotos = Array.isArray(trip?.photos)
    ? trip.photos
        .map((p: any) => (typeof p === 'string' ? p : p?.url))
        .filter((u: any): u is string => typeof u === 'string' && u.length > 0)
    : []

  const stopPhotos = Array.isArray(trip?.stops)
    ? trip.stops
        .map((s: any) => s?.image)
        .filter((u: any): u is string => typeof u === 'string' && u.length > 0)
    : []

  const dayPhotos = Array.isArray(trip?.itinerary)
    ? trip.itinerary
        .map((d: any) => d?.image)
        .filter((u: any): u is string => typeof u === 'string' && u.length > 0)
    : []

  const cover = typeof trip?.coverImage === 'string' && trip.coverImage ? [trip.coverImage] : []

  // Deduplicate while strictly preserving user-added photos first
  const seen = new Set<string>()
  const ordered: string[] = []
  for (const url of [...userSaved, ...inlineTripPhotos, ...stopPhotos, ...dayPhotos, ...cover]) {
    if (seen.has(url)) continue
    seen.add(url)
    ordered.push(url)
  }
  return ordered
}

export function analyzeUserBehaviorSignals(trip: any): UserBehaviorProfile {
  const countsLang = new Map<string, number>()
  const countsGrade = new Map<FilmGrade, number>()
  const countsTransition = new Map<TransitionStyle, number>()
  const countsAspect = new Map<AspectMode, number>()
  const favoriteArtists: string[] = []
  const keywordHits = new Set<string>()
  let recentAiTopic = ''

  // 1. Read user behavior from past customized journals in localStorage
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(JOURNAL_STORAGE_PREFIX)) continue
      const raw = localStorage.getItem(key)
      if (!raw) continue
      const parsed = JSON.parse(raw)
      if (parsed?.autoGenerated) continue
      if (parsed?.grade) {
        countsGrade.set(parsed.grade, (countsGrade.get(parsed.grade) || 0) + 1)
      }
      if (parsed?.overlays?.transition) {
        countsTransition.set(
          parsed.overlays.transition,
          (countsTransition.get(parsed.overlays.transition) || 0) + 1
        )
      }
      if (parsed?.aspect) {
        countsAspect.set(parsed.aspect, (countsAspect.get(parsed.aspect) || 0) + 1)
      }
      const langLabel = String(parsed?.music?.languageLabel || '').toLowerCase()
      for (const entry of KNOWN_LANG_KEYWORDS) {
        if (langLabel.includes(entry.lang)) {
          countsLang.set(entry.lang, (countsLang.get(entry.lang) || 0) + 2)
        }
      }
      if (parsed?.music?.artist && parsed.music.sourceType === 'catalog') {
        const artistFirst = String(parsed.music.artist).split(/[,&]/)[0].trim()
        if (artistFirst && !favoriteArtists.includes(artistFirst)) {
          favoriteArtists.push(artistFirst)
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }

  // 2. Read TravelAI chat history for active user to learn preferences & vibes
  const aiTexts: string[] = []
  try {
    const activeUid = auth.currentUser?.uid
    const histKey = activeUid ? `TRAVELAI_HISTORY_V1_${activeUid}` : 'TRAVELAI_HISTORY_V1'
    const rawHist = localStorage.getItem(histKey)
    const sessions = rawHist ? JSON.parse(rawHist) : []
    if (Array.isArray(sessions)) {
      for (const sess of sessions.slice(0, 6)) {
        if (!recentAiTopic && typeof sess?.title === 'string') {
          recentAiTopic = sess.title
        }
        const msgs = Array.isArray(sess?.msgs) ? sess.msgs : []
        for (const m of msgs.slice(-8)) {
          if (typeof m?.text === 'string') {
            aiTexts.push(m.text)
          }
        }
      }
    }
  } catch {
    // Ignore parse errors
  }

  const tripText = [
    trip?.destination,
    trip?.country,
    trip?.title,
    trip?.description,
    trip?.route,
    ...aiTexts
  ]
    .filter(Boolean)
    .join(' ')

  for (const entry of KNOWN_LANG_KEYWORDS) {
    if (entry.patterns.test(tripText)) {
      countsLang.set(entry.lang, (countsLang.get(entry.lang) || 0) + 1)
    }
  }

  const moodList = [
    'mountain',
    'himalaya',
    'beach',
    'coastal',
    'road trip',
    'heritage',
    'temple',
    'sunset',
    'nightlife',
    'snow',
    'desert',
    'romantic',
    'chill',
    'lofi',
    'acoustic',
    'adventure',
    'trek'
  ]
  for (const kw of moodList) {
    if (new RegExp(`\\b${kw}\\b`, 'i').test(tripText)) {
      keywordHits.add(kw)
    }
  }

  // Region-aware defaults when no explicit history preference exists
  const countryStr = `${trip?.country || ''} ${trip?.destination || ''}`.toLowerCase()
  let defaultLang = 'trending'
  if (/japan|tokyo|kyoto|osaka/.test(countryStr)) defaultLang = 'japanese'
  else if (/korea|seoul|busan/.test(countryStr)) defaultLang = 'korean'
  else if (/france|paris/.test(countryStr)) defaultLang = 'french'
  else if (/spain|madrid|barcelona/.test(countryStr)) defaultLang = 'spanish'
  else if (/uae|dubai|abu dhabi/.test(countryStr)) defaultLang = 'arabic'
  else if (/india|kedarnath|goa|manali|ladakh|jaipur|kerala|kashmir|varanasi|rishikesh/.test(countryStr)) {
    defaultLang = 'trending'
  } else if (countryStr.trim()) {
    defaultLang = 'english'
  }

  const pickTop = <T extends string>(map: Map<T, number>, fallback: T): T => {
    let best = fallback
    let max = 0
    for (const [k, v] of map.entries()) {
      if (v > max) {
        max = v
        best = k
      }
    }
    return best
  }

  let defaultGrade: FilmGrade = 'warm'
  let defaultTransition: TransitionStyle = 'crossfade'
  if (/tokyo|seoul|dubai|night|city|neon/.test(tripText.toLowerCase())) {
    defaultGrade = 'teal-amber'
    defaultTransition = 'zoom'
  } else if (/bali|goa|beach|island|maldives|coast|ocean/.test(tripText.toLowerCase())) {
    defaultGrade = 'crisp'
    defaultTransition = 'slide'
  } else if (/sunrise|sunset|desert|jaipur|golden|temple|kedarnath|himalaya/.test(tripText.toLowerCase())) {
    defaultGrade = 'golden'
    defaultTransition = 'crossfade'
  }

  return {
    preferredLang: pickTop(countsLang, defaultLang),
    preferredGrade: pickTop(countsGrade, defaultGrade),
    preferredTransition: pickTop(countsTransition, defaultTransition),
    preferredAspect: pickTop(countsAspect, '9:16'),
    travelAiKeywords: Array.from(keywordHits),
    favoriteArtists,
    recentAiTopic
  }
}

export function buildAutoScenesForTrip(trip: any): JournalScene[] {
  const tripId = getCanonicalTripId(trip)
  const normId = normalizeId(trip?.id || trip?.destination || trip?.title)
  const allPhotos = gatherJourneyPhotos(trip)
  const userPhotosOnly = [
    ...loadTripPhotos(tripId),
    ...(normId !== tripId ? loadTripPhotos(normId) : [])
  ]

  const savedMainNote = readSavedNoteForTrip(trip)

  const stops: any[] = Array.isArray(trip?.stops) ? trip.stops : []
  const rawDays: any[] =
    Array.isArray(trip?.itinerary) && trip.itinerary.length > 0
      ? trip.itinerary
      : Array.isArray(trip?.days)
        ? trip.days
        : []

  const motions: MotionPreset[] = ['zoom-in', 'pan-right', 'zoom-out', 'pan-left']
  const scenes: JournalScene[] = []

  // When user uploaded multiple photos to this journey, build one cinematic scene per photo!
  if (userPhotosOnly.length > 0) {
    const targetCount = Math.min(8, Math.max(userPhotosOnly.length, Math.min(stops.length || rawDays.length || 1, 6)))
    for (let idx = 0; idx < targetCount; idx++) {
      const photoUrl = allPhotos[idx % allPhotos.length]
      const matchingStop = stops[idx]
      const matchingDay =
        (matchingStop && rawDays.find(d => Number(d?.day) === Number(matchingStop?.day))) || rawDays[idx]
      const actText = Array.isArray(matchingDay?.activities)
        ? matchingDay.activities.slice(0, 2).join(' · ')
        : Array.isArray(matchingDay?.main)
          ? matchingDay.main.slice(0, 2).join(' · ')
          : ''

      scenes.push({
        id: `auto-scene-${idx}-${Date.now()}`,
        dayLabel: matchingStop?.day ? `Day ${matchingStop.day}` : matchingDay?.day ? `Day ${matchingDay.day}` : `Moment ${idx + 1}`,
        title: String(matchingStop?.name || matchingDay?.title || trip?.destination || `Highlight ${idx + 1}`),
        location: String(trip?.destination || trip?.country || ''),
        note: String(
          matchingDay?.tip || actText || savedMainNote || trip?.description || `${trip?.destination || 'Journey'} memory`
        ).slice(0, 140),
        image: photoUrl,
        motion: motions[idx % motions.length],
        durationWeight: idx === 0 ? 1.5 : 1,
        scrim: 'standard'
      })
    }
    return scenes
  }

  if (stops.length > 0) {
    stops.slice(0, 6).forEach((s, idx) => {
      const matchingDay = rawDays.find(d => Number(d?.day) === Number(s?.day)) || rawDays[idx]
      const actText = Array.isArray(matchingDay?.activities)
        ? matchingDay.activities.slice(0, 2).join(' · ')
        : Array.isArray(matchingDay?.main)
          ? matchingDay.main.slice(0, 2).join(' · ')
          : ''
      scenes.push({
        id: `auto-scene-${idx}-${Date.now()}`,
        dayLabel: `Day ${s?.day || idx + 1}`,
        title: String(s?.name || `Stop ${idx + 1}`),
        location: String(trip?.destination || trip?.country || ''),
        note: String(matchingDay?.tip || actText || trip?.description || `${s?.name}`).slice(0, 140),
        image: allPhotos[idx % Math.max(1, allPhotos.length)] || s?.image || trip?.coverImage,
        motion: motions[idx % motions.length],
        durationWeight: 1,
        scrim: 'standard'
      })
    })
  } else if (rawDays.length > 0) {
    rawDays.slice(0, 6).forEach((d, idx) => {
      const actText = Array.isArray(d?.activities)
        ? d.activities.slice(0, 2).join(' · ')
        : Array.isArray(d?.main)
          ? d.main.slice(0, 2).join(' · ')
          : ''
      scenes.push({
        id: `auto-scene-${idx}-${Date.now()}`,
        dayLabel: `Day ${d?.day || idx + 1}`,
        title: String(d?.title || `Day ${idx + 1}`),
        location: String(trip?.destination || trip?.country || ''),
        note: String(d?.tip || actText || `${trip?.destination || trip?.title}`).slice(0, 140),
        image: allPhotos[idx % Math.max(1, allPhotos.length)] || trip?.coverImage,
        motion: motions[idx % motions.length],
        durationWeight: 1,
        scrim: 'standard'
      })
    })
  } else {
    scenes.push({
      id: `auto-scene-0-${Date.now()}`,
      dayLabel: 'Day 1',
      title: String(trip?.destination || trip?.title || 'Journey'),
      location: String(trip?.country || ''),
      note: buildSmartJournalSummary(trip, savedMainNote).slice(0, 140),
      image: allPhotos[0] || trip?.coverImage,
      motion: 'zoom-in',
      durationWeight: 1,
      scrim: 'standard'
    })
  }

  return scenes
}

export function buildAutoProjectSkeleton(trip: any): JournalProject {
  const tripId = getCanonicalTripId(trip)
  const profile = analyzeUserBehaviorSignals(trip)
  const scenes = buildAutoScenesForTrip(trip)
  const savedMainNote = readSavedNoteForTrip(trip)

  const presetFallback =
    BUILT_IN_SOUNDSCAPES.find(p =>
      profile.preferredLang === 'japanese'
        ? p.id === 'tokyo-lofi'
        : profile.preferredLang === 'korean'
          ? p.id === 'seoul-indie'
          : profile.preferredLang === 'french'
            ? p.id === 'parisian-waltz'
            : profile.preferredLang === 'spanish'
              ? p.id === 'spanish-coast'
              : profile.preferredLang === 'arabic'
                ? p.id === 'desert-oud'
                : profile.preferredLang === 'hindi' || profile.preferredLang === 'trending'
                  ? p.id === 'himalayan-bansuri'
                  : p.id === 'acoustic-wanderer'
    ) || BUILT_IN_SOUNDSCAPES[0]

  const music: MusicTrackConfig = {
    ...DEFAULT_MUSIC,
    sourceType: 'preset',
    presetId: presetFallback.id,
    trackId: presetFallback.id,
    title: presetFallback.title,
    artist: 'TravelMate Score',
    languageLabel: presetFallback.region
  }

  return {
    storyTitle: buildSmartStoryTitle(trip),
    mainNote: buildSmartJournalSummary(trip, savedMainNote),
    grade: profile.preferredGrade,
    aspect: profile.preferredAspect,
    visuals: { ...DEFAULT_VISUALS },
    overlays: {
      ...DEFAULT_OVERLAYS,
      transition: profile.preferredTransition
    },
    music,
    scenes,
    autoGenerated: true,
    sourceTripId: tripId,
    updatedAt: new Date().toISOString()
  }
}

export function loadAutoJournalIndex(): Record<string, { addedAt: string; destination: string; updatedAt: string }> {
  try {
    const raw = localStorage.getItem(AUTO_JOURNAL_INDEX_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function recordAutoJournalIndexEntry(tripId: string, destination: string, addedAt: string, updatedAt: string): void {
  try {
    const current = loadAutoJournalIndex()
    current[tripId] = { addedAt, destination, updatedAt }
    localStorage.setItem(AUTO_JOURNAL_INDEX_KEY, JSON.stringify(current))
  } catch {
    // Ignore storage quota issues
  }
}

export function readStoredJournalEntry(trip: any): { key: string; project: JournalProject } | null {
  const tripId = getCanonicalTripId(trip)
  const normId = normalizeId(trip?.id || trip?.destination || trip?.title)
  const candidateKeys = Array.from(
    new Set([getJournalStorageKey(tripId), getJournalStorageKey(normId)])
  )

  const fallback = buildAutoProjectSkeleton(trip)
  for (const key of candidateKeys) {
    try {
      const raw = localStorage.getItem(key)
      if (!raw) continue
      const parsed = JSON.parse(raw)
      return { key, project: normalizeJournalProject(parsed, fallback) }
    } catch {
      // Ignore malformed entry
    }
  }
  return null
}

function dispatchJournalsUpdated(tripId: string, status: 'created' | 'updated' | 'preserved'): void {
  try {
    window.dispatchEvent(
      new CustomEvent('travelmate_journals_updated', {
        detail: { tripId, status }
      })
    )
  } catch {
    window.dispatchEvent(new Event('travelmate_journals_updated'))
  }
}

/**
 * Background pre-caching of a behavior-matched trending soundtrack for a freshly completed trip.
 * Never overwrites user edits if the user customizes the journal before download completes.
 */
export async function hydrateAutoJournalAudio(trip: any, explicitTripId?: string): Promise<boolean> {
  const tripId = explicitTripId || getCanonicalTripId(trip)
  if (!tripId || pendingAudioHydrations.has(tripId)) return false

  pendingAudioHydrations.add(tripId)
  try {
    const storageKey = getJournalStorageKey(tripId)
    const existingRaw = localStorage.getItem(storageKey)
    if (existingRaw) {
      const parsed = JSON.parse(existingRaw)
      if (!parsed?.autoGenerated || (parsed?.music?.sourceType && parsed.music.sourceType !== 'preset')) {
        return false
      }
    }

    const existingBlob = await loadTripAudioBlob(`travelmate_journal_audio_${tripId}`)
    if (existingBlob) return false

    const match = await pickSmartTrendingTrackForTrip(trip)
    if (!match) return false

    // Verify again before writing so manual edits made during fetch are never clobbered
    const latestRaw = localStorage.getItem(storageKey)
    if (!latestRaw) return false
    const latestParsed = JSON.parse(latestRaw)
    if (!latestParsed?.autoGenerated || (latestParsed?.music?.sourceType && latestParsed.music.sourceType !== 'preset')) {
      return false
    }

    let durationSec = Math.max(15, Math.round((Number(match.track.durationMs || 30000) / 1000) * 10) / 10)
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      if (AudioCtx) {
        const arr = await match.blob.slice(0).arrayBuffer()
        const ctx = new AudioCtx()
        const decoded = await ctx.decodeAudioData(arr)
        durationSec = Math.round(decoded.duration * 10) / 10
        await ctx.close()
      }
    } catch {
      // Fallback to track metadata duration
    }

    await saveTripAudioBlob(`travelmate_journal_audio_${tripId}`, match.blob)

    // Re-check once more after IndexedDB save
    const postRaw = localStorage.getItem(storageKey)
    if (!postRaw) return false
    const postParsed = JSON.parse(postRaw)
    if (!postParsed?.autoGenerated || (postParsed?.music?.sourceType && postParsed.music.sourceType !== 'preset')) {
      return false
    }

    const smartStart = durationSec > 90 ? Math.round(durationSec * 0.28 * 10) / 10 : 0
    const updatedProject: JournalProject = {
      ...postParsed,
      music: {
        ...(postParsed.music || DEFAULT_MUSIC),
        sourceType: 'catalog',
        trackId: match.track.id,
        title: match.track.title,
        artist: match.track.artist,
        languageLabel: match.languageLabel,
        artworkUrl: match.track.artworkUrl,
        previewUrl: match.track.previewUrl,
        durationSec,
        trimStartSec: smartStart,
        clipDurationSec: Math.min(30, Math.max(5, durationSec))
      },
      autoGenerated: true,
      updatedAt: new Date().toISOString()
    }

    localStorage.setItem(storageKey, JSON.stringify(updatedProject))
    recordAutoJournalIndexEntry(
      tripId,
      String(trip?.destination || trip?.title || 'Trip'),
      updatedProject.autoAddedAt || updatedProject.updatedAt,
      updatedProject.updatedAt
    )
    dispatchJournalsUpdated(tripId, 'updated')
    return true
  } catch {
    return false
  } finally {
    pendingAudioHydrations.delete(tripId)
  }
}

/**
 * Automatically compiles and stores a Digital Travel Journal entry for a completed trip.
 * Safe & idempotent: never overwrites user-customized journals (`autoGenerated === false`).
 */
export function autoAddTripToJournal(
  trip: any,
  options?: { force?: boolean; preloadAudio?: boolean }
): { tripId: string; project: JournalProject; status: 'created' | 'updated' | 'preserved' } | null {
  if (!trip || typeof trip !== 'object') return null

  const tripId = getCanonicalTripId(trip)
  const storageKey = getJournalStorageKey(tripId)
  const existing = readStoredJournalEntry(trip)

  if (existing && !existing.project.autoGenerated && !options?.force) {
    return { tripId, project: existing.project, status: 'preserved' }
  }

  const nowIso = new Date().toISOString()
  const skeleton = buildAutoProjectSkeleton(trip)

  if (existing && existing.project.autoGenerated && !options?.force) {
    const existingMusic = existing.project.music
    const hasRichAudio =
      existingMusic?.sourceType === 'catalog' || existingMusic?.sourceType === 'upload'
    const existingPhotosCount = existing.project.scenes.filter(s => Boolean(s.image)).length
    const nextPhotosCount = skeleton.scenes.filter(s => Boolean(s.image)).length
    const notesChanged =
      existing.project.mainNote !== skeleton.mainNote ||
      existing.project.storyTitle !== skeleton.storyTitle

    // Skip churn if scenes/notes/title are already synced
    if (
      existing.key === storageKey &&
      !notesChanged &&
      existing.project.scenes.length === skeleton.scenes.length &&
      existingPhotosCount === nextPhotosCount
    ) {
      return { tripId, project: existing.project, status: 'preserved' }
    }

    const refreshed: JournalProject = {
      ...skeleton,
      music: hasRichAudio ? existingMusic : skeleton.music,
      autoGenerated: true,
      autoAddedAt: existing.project.autoAddedAt || nowIso,
      sourceTripId: tripId,
      updatedAt: nowIso
    }

    try {
      localStorage.setItem(storageKey, JSON.stringify(refreshed))
      recordAutoJournalIndexEntry(
        tripId,
        String(trip?.destination || trip?.title || 'Trip'),
        refreshed.autoAddedAt || nowIso,
        nowIso
      )
      dispatchJournalsUpdated(tripId, 'updated')
    } catch {
      return { tripId, project: refreshed, status: 'preserved' }
    }

    if (options?.preloadAudio !== false && refreshed.music.sourceType === 'preset') {
      void hydrateAutoJournalAudio(trip, tripId)
    }

    return { tripId, project: refreshed, status: 'updated' }
  }

  const created: JournalProject = {
    ...skeleton,
    autoGenerated: true,
    autoAddedAt: existing?.project?.autoAddedAt || nowIso,
    sourceTripId: tripId,
    updatedAt: nowIso
  }

  try {
    localStorage.setItem(storageKey, JSON.stringify(created))
    recordAutoJournalIndexEntry(
      tripId,
      String(trip?.destination || trip?.title || 'Trip'),
      created.autoAddedAt || nowIso,
      nowIso
    )
    dispatchJournalsUpdated(tripId, 'created')
  } catch {
    return { tripId, project: created, status: 'preserved' }
  }

  if (options?.preloadAudio !== false && created.music.sourceType === 'preset') {
    void hydrateAutoJournalAudio(trip, tripId)
  }

  return { tripId, project: created, status: 'created' }
}

/**
 * Ensures every completed user trip has a compiled Digital Travel Journal entry ready.
 */
export function syncAllCompletedTripsToJournals(
  completedTrips: any[],
  options?: { preloadLatestAudio?: boolean }
): number {
  if (!Array.isArray(completedTrips) || completedTrips.length === 0) return 0
  let createdOrUpdated = 0
  let preloadedOne = false
  const seen = new Set<string>()

  for (const trip of completedTrips) {
    if (!trip) continue
    const tripId = getCanonicalTripId(trip)
    if (seen.has(tripId)) continue
    seen.add(tripId)

    const shouldPreload = Boolean(options?.preloadLatestAudio && !preloadedOne)
    const res = autoAddTripToJournal(trip, { preloadAudio: shouldPreload })
    if (res && (res.status === 'created' || res.status === 'updated')) {
      createdOrUpdated += 1
      if (res.status === 'created' && shouldPreload) {
        preloadedOne = true
      }
    }
  }

  return createdOrUpdated
}

export interface AutoTrackMatch {
  track: {
    id: string
    title: string
    artist: string
    genre: string
    year?: string
    artworkUrl: string
    previewUrl: string
    durationMs: number
    isFullTrack?: boolean
  }
  languageLabel: string
  blob: Blob
}

/**
 * Selects a trending song matched to user behavior (TravelAI history + previous journals + destination)
 * and fetches the audio stream so the 30s film is immediately ready to play and export.
 */
export async function pickSmartTrendingTrackForTrip(
  trip: any,
  excludeTrackId?: string
): Promise<AutoTrackMatch | null> {
  const profile = analyzeUserBehaviorSignals(trip)
  const lang = profile.preferredLang || 'trending'

  try {
    const res = await fetch(`/api/music/trending?lang=${encodeURIComponent(lang)}&limit=14`)
    if (!res.ok) return null
    const data = await res.json()
    let candidates: any[] = Array.isArray(data?.tracks) ? data.tracks : []

    if (candidates.length === 0 && lang !== 'trending') {
      const fallbackRes = await fetch('/api/music/trending?lang=trending&limit=14')
      if (fallbackRes.ok) {
        const fbData = await fallbackRes.json()
        candidates = Array.isArray(fbData?.tracks) ? fbData.tracks : []
      }
    }

    if (candidates.length === 0) return null

    // Score candidates using user behavior (favorite artists + TravelAI mood keywords + full-track preference)
    const scored = candidates
      .filter(t => t?.previewUrl && t.id !== excludeTrackId)
      .map((t, index) => {
        let score = 50 - index * 2
        if (t.isFullTrack) score += 20
        if (t.year === '2026' || t.year === '2025') score += 10
        const hay = `${t.title || ''} ${t.artist || ''} ${t.genre || ''}`.toLowerCase()
        for (const fav of profile.favoriteArtists) {
          if (hay.includes(fav.toLowerCase())) score += 25
        }
        for (const kw of profile.travelAiKeywords) {
          if (hay.includes(kw.toLowerCase())) score += 6
        }
        return { t, score }
      })
      .sort((a, b) => b.score - a.score)

    const pool = scored.slice(0, 4).map(s => s.t)
    // Try up to 3 top candidates in case a stream fails
    for (const chosen of pool) {
      try {
        const streamRes = await fetch(`/api/music/stream?url=${encodeURIComponent(chosen.previewUrl)}`)
        if (!streamRes.ok) continue
        const blob = await streamRes.blob()
        if (blob.size < 1024) continue
        const langLabel = lang === 'trending' ? chosen.genre || 'Trending' : lang.replace(/^./, c => c.toUpperCase())
        return { track: chosen, languageLabel: langLabel, blob }
      } catch {
        // Try next candidate
      }
    }
  } catch {
    // Offline fallback handled cleanly by caller
  }
  return null
}
