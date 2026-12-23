import { DESTINATION_COVERS } from './destinationCovers'

export interface PublicFigureProfile {
  uid: string
  fullName: string
  username: string
  category: string
  followersLabel: string
  location: string
  bio: string
  avatarUrl: string
  coverUrl: string
  isVerified: boolean
  isPublicFigure: boolean
  aliases?: string[]
  featuredDestinations?: string[]
}

const CACHE_KEY = 'travelmate_public_figures_cache_v1'

export const CURATED_PUBLIC_FIGURES: PublicFigureProfile[] = [
  {
    uid: 'pf_virat_kohli',
    fullName: 'Virat Kohli',
    username: 'virat.kohli',
    category: 'Public Figure · Cricketer',
    followersLabel: '271M',
    location: 'London · Mumbai · Delhi',
    bio: 'Cricketer, fitness enthusiast, mountain lover & coffee explorer.',
    avatarUrl: DESTINATION_COVERS.defaultMountain,
    coverUrl: DESTINATION_COVERS.swiss,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['king kohli', 'cheeku', 'rcb', 'kohli', 'vk'],
    featuredDestinations: ['London', 'Mumbai', 'Rishikesh', 'Zermatt'],
  },
  {
    uid: 'pf_cristiano',
    fullName: 'Cristiano Ronaldo',
    username: 'cristiano',
    category: 'Public Figure · Athlete',
    followersLabel: '648M',
    location: 'Madeira · Riyadh · Madrid',
    bio: 'Footballer, Madeira native, island coastlines & stadium journeys worldwide.',
    avatarUrl: DESTINATION_COVERS.dubai,
    coverUrl: DESTINATION_COVERS.amalfi,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['cr7', 'ronaldo', 'madeira'],
    featuredDestinations: ['Madeira', 'Dubai', 'Madrid', 'Lisbon'],
  },
  {
    uid: 'pf_leomessi',
    fullName: 'Leo Messi',
    username: 'leomessi',
    category: 'Public Figure · Athlete',
    followersLabel: '505M',
    location: 'Rosario · Barcelona · Miami',
    bio: 'World champion footballer sharing family travels, coastlines & matchdays.',
    avatarUrl: DESTINATION_COVERS.amalfi,
    coverUrl: DESTINATION_COVERS.goa,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['lionel messi', 'messi', 'lm10'],
    featuredDestinations: ['Barcelona', 'Miami', 'Rosario', 'Ibiza'],
  },
  {
    uid: 'pf_iamsrk',
    fullName: 'Shah Rukh Khan',
    username: 'iamsrk',
    category: 'Public Figure · Actor',
    followersLabel: '48M',
    location: 'Mumbai · Dubai · London',
    bio: 'Cinema storyteller, Mannat to the Swiss Alps, always chasing golden hour.',
    avatarUrl: DESTINATION_COVERS.dubai,
    coverUrl: DESTINATION_COVERS.swiss,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['srk', 'shahrukh', 'king khan', 'shah rukh'],
    featuredDestinations: ['Mumbai', 'Switzerland', 'Dubai', 'London'],
  },
  {
    uid: 'pf_priyankachopra',
    fullName: 'Priyanka Chopra Jonas',
    username: 'priyankachopra',
    category: 'Public Figure · Actor & Producer',
    followersLabel: '92M',
    location: 'Los Angeles · Mumbai · New York',
    bio: 'Global actor, producer, and perpetual traveler between LA, NYC, and India.',
    avatarUrl: DESTINATION_COVERS.amalfi,
    coverUrl: DESTINATION_COVERS.dubai,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['pc', 'priyanka', 'nick jonas'],
    featuredDestinations: ['New York', 'Mumbai', 'Paris', 'Udaipur'],
  },
  {
    uid: 'pf_deepikapadukone',
    fullName: 'Deepika Padukone',
    username: 'deepikapadukone',
    category: 'Public Figure · Actor',
    followersLabel: '80M',
    location: 'Mumbai · Bengaluru · Paris',
    bio: 'Actor, founder & slow-travel admirer from Bengaluru to Lake Como.',
    avatarUrl: DESTINATION_COVERS.amalfi,
    coverUrl: DESTINATION_COVERS.swiss,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['dp', 'deepika'],
    featuredDestinations: ['Lake Como', 'Bengaluru', 'Paris', 'Mumbai'],
  },
  {
    uid: 'pf_msdhoni',
    fullName: 'MS Dhoni',
    username: 'mahi7781',
    category: 'Public Figure · Cricketer',
    followersLabel: '49M',
    location: 'Ranchi · Chennai · Himalayas',
    bio: 'Captain Cool. Motorcycles, hill roads, organic farms & quiet Himalayan rides.',
    avatarUrl: DESTINATION_COVERS.ladakh,
    coverUrl: DESTINATION_COVERS.defaultMountain,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['dhoni', 'mahi', 'thala', 'captain cool', 'msd'],
    featuredDestinations: ['Ranchi', 'Leh Ladakh', 'Shimla', 'Chennai'],
  },
  {
    uid: 'pf_sachintendulkar',
    fullName: 'Sachin Tendulkar',
    username: 'sachintendulkar',
    category: 'Public Figure · Cricket Legend',
    followersLabel: '50M',
    location: 'Mumbai · Mussoorie · London',
    bio: 'Exploring scenic road trips, coastal Kerala, tea gardens & heritage towns.',
    avatarUrl: DESTINATION_COVERS.goa,
    coverUrl: DESTINATION_COVERS.defaultMountain,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['sachin', 'master blaster', 'tendulkar'],
    featuredDestinations: ['Mussoorie', 'Kerala', 'Mumbai', 'London'],
  },
  {
    uid: 'pf_narendramodi',
    fullName: 'Narendra Modi',
    username: 'narendramodi',
    category: 'Public Figure · Leader',
    followersLabel: '93M',
    location: 'New Delhi · Varanasi · Kedarnath',
    bio: 'Prime Minister of India. Sharing Indian heritage sites, Kedarnath & global summits.',
    avatarUrl: DESTINATION_COVERS.kedarnath,
    coverUrl: DESTINATION_COVERS.ladakh,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['pm modi', 'modi', 'namo'],
    featuredDestinations: ['Kedarnath', 'Varanasi', 'Lakshadweep', 'New Delhi'],
  },
  {
    uid: 'pf_taylorswift',
    fullName: 'Taylor Swift',
    username: 'taylorswift',
    category: 'Public Figure · Musician',
    followersLabel: '283M',
    location: 'Nashville · New York · London',
    bio: 'Songwriter touring cities worldwide — Cornelia Street to Lake Como.',
    avatarUrl: DESTINATION_COVERS.amalfi,
    coverUrl: DESTINATION_COVERS.tokyo,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['taylor', 'swift', 'eras tour'],
    featuredDestinations: ['New York', 'London', 'Tokyo', 'Paris'],
  },
  {
    uid: 'pf_sundarpichai',
    fullName: 'Sundar Pichai',
    username: 'sundarpichai',
    category: 'Public Figure · Tech Executive',
    followersLabel: '4.1M',
    location: 'Mountain View · Chennai · Madurai',
    bio: 'Building technology & exploring cities, cricket grounds, and coastal cafes.',
    avatarUrl: DESTINATION_COVERS.tokyo,
    coverUrl: DESTINATION_COVERS.dubai,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['sundar', 'google ceo', 'pichai'],
    featuredDestinations: ['San Francisco', 'Chennai', 'Tokyo', 'Singapore'],
  },
  {
    uid: 'pf_kamiya_jani',
    fullName: 'Kamiya Jani',
    username: 'kamiya_jani',
    category: 'Public Figure · Travel Creator',
    followersLabel: '1.6M',
    location: 'Mumbai · Ladakh · Kashmir',
    bio: 'Founder of Curly Tales. Food trails, luxury retreats & hidden gems across India.',
    avatarUrl: DESTINATION_COVERS.goa,
    coverUrl: DESTINATION_COVERS.ladakh,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['curly tales', 'kamiya'],
    featuredDestinations: ['Udaipur', 'Kashmir', 'Goa', 'Dubai'],
  },
  {
    uid: 'pf_tanyakhanijow',
    fullName: 'Tanya Khanijow',
    username: 'tanyakhanijow',
    category: 'Public Figure · Travel Filmmaker',
    followersLabel: '1.2M',
    location: 'New Delhi · Spiti · Bali',
    bio: 'Solo travel filmmaker documenting sustainable journeys & mountain passes.',
    avatarUrl: DESTINATION_COVERS.ladakh,
    coverUrl: DESTINATION_COVERS.goa,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['tanya', 'khanijow'],
    featuredDestinations: ['Spiti Valley', 'Bali', 'Meghalaya', 'Ladakh'],
  },
  {
    uid: 'pf_drewbinsky',
    fullName: 'Drew Binsky',
    username: 'drewbinsky',
    category: 'Public Figure · World Traveler',
    followersLabel: '4.8M',
    location: 'Every Country · 197/197 Nations',
    bio: 'Visited all 197 countries. Cultural stories, street food & border crossings.',
    avatarUrl: DESTINATION_COVERS.tokyo,
    coverUrl: DESTINATION_COVERS.amalfi,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['drew', '197 countries', 'binsky'],
    featuredDestinations: ['Tokyo', 'Cairo', 'Varanasi', 'Reykjavik'],
  },
  {
    uid: 'pf_beargrylls',
    fullName: 'Bear Grylls',
    username: 'beargrylls',
    category: 'Public Figure · Adventurer',
    followersLabel: '7.4M',
    location: 'North Wales · Himalayas · Alps',
    bio: 'Adventurer, writer & survivalist exploring wild mountains and remote islands.',
    avatarUrl: DESTINATION_COVERS.defaultMountain,
    coverUrl: DESTINATION_COVERS.ladakh,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['bear', 'grylls', 'man vs wild'],
    featuredDestinations: ['Jim Corbett', 'Swiss Alps', 'Iceland', 'Wales'],
  },
  {
    uid: 'pf_lewishamilton',
    fullName: 'Lewis Hamilton',
    username: 'lewishamilton',
    category: 'Public Figure · F1 Driver',
    followersLabel: '39M',
    location: 'Monaco · London · Suzuka',
    bio: 'Formula 1 driver chasing circuits, alpine trails, and Tokyo night streets.',
    avatarUrl: DESTINATION_COVERS.tokyo,
    coverUrl: DESTINATION_COVERS.dubai,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['lh44', 'hamilton', 'f1'],
    featuredDestinations: ['Monaco', 'Tokyo', 'Silverstone', 'Melbourne'],
  },
  {
    uid: 'pf_arijitsingh',
    fullName: 'Arijit Singh',
    username: 'arijitsingh',
    category: 'Public Figure · Musician',
    followersLabel: '14M',
    location: 'Jiaganj · Mumbai · London',
    bio: 'Musician & quiet traveler finding melodies in riverside towns and hills.',
    avatarUrl: DESTINATION_COVERS.kedarnath,
    coverUrl: DESTINATION_COVERS.defaultMountain,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['arijit', 'singer'],
    featuredDestinations: ['Jiaganj', 'Darjeeling', 'London', 'Mumbai'],
  },
  {
    uid: 'pf_mrbeast',
    fullName: 'MrBeast',
    username: 'mrbeast',
    category: 'Public Figure · Digital Creator',
    followersLabel: '64M',
    location: 'Greenville · Antarctica · Giza',
    bio: 'Global adventures, extreme island trips & world-record expeditions.',
    avatarUrl: DESTINATION_COVERS.dubai,
    coverUrl: DESTINATION_COVERS.amalfi,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['jimmy donaldson', 'beast'],
    featuredDestinations: ['Antarctica', 'Cairo', 'Tokyo', 'Dubai'],
  },
  {
    uid: 'pf_natgeo',
    fullName: 'National Geographic Travel',
    username: 'natgeotravel',
    category: 'Public Figure · Media & Expeditions',
    followersLabel: '47M',
    location: 'Global Expeditions',
    bio: 'Visual dispatches from glaciers, national parks, reefs & ancient trails.',
    avatarUrl: DESTINATION_COVERS.swiss,
    coverUrl: DESTINATION_COVERS.ladakh,
    isVerified: true,
    isPublicFigure: true,
    aliases: ['natgeo', 'national geographic'],
    featuredDestinations: ['Patagonia', 'Ladakh', 'Iceland', 'Serengeti'],
  },
]

function readCachedFigures(): Record<string, PublicFigureProfile> {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function cachePublicFigures(items: PublicFigureProfile[]): void {
  if (!items.length) return
  try {
    const existing = readCachedFigures()
    for (const item of items) {
      if (item.uid) {
        existing[item.uid.toLowerCase()] = item
        existing[item.username.replace(/^@/, '').toLowerCase()] = item
      }
    }
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(existing))
  } catch {}
}

export function findCuratedPublicFigure(idOrHandle: string): PublicFigureProfile | null {
  const clean = decodeURIComponent(String(idOrHandle || ''))
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
  if (!clean) return null

  const curatedMatch = CURATED_PUBLIC_FIGURES.find(
    (pf) =>
      pf.uid.toLowerCase() === clean ||
      pf.username.toLowerCase() === clean ||
      pf.fullName.toLowerCase() === clean ||
      (pf.aliases || []).some((a) => a.toLowerCase() === clean)
  )
  if (curatedMatch) return curatedMatch

  const cached = readCachedFigures()
  return cached[clean] || null
}

export function searchCuratedPublicFigures(rawQuery: string): PublicFigureProfile[] {
  const q = rawQuery.trim().replace(/^@+/, '').toLowerCase()
  if (!q) return CURATED_PUBLIC_FIGURES.slice(0, 8)

  return CURATED_PUBLIC_FIGURES.filter((pf) => {
    const hay = [
      pf.fullName,
      pf.username,
      pf.category,
      pf.location,
      ...(pf.aliases || []),
      ...(pf.featuredDestinations || []),
    ]
      .join(' ')
      .toLowerCase()
    return hay.includes(q)
  })
}

export async function searchRemotePublicFigures(
  rawQuery: string,
  signal?: AbortSignal
): Promise<PublicFigureProfile[]> {
  const q = rawQuery.trim().replace(/^@+/, '')
  if (q.length < 2) return []

  try {
    const res = await fetch(
      `/api/search/public-figures?q=${encodeURIComponent(q)}`,
      { signal }
    )
    if (!res.ok) return []
    const data = await res.json()
    const items: PublicFigureProfile[] = Array.isArray(data?.figures)
      ? data.figures
          .filter((item: any) => item?.uid && item?.fullName)
          .map((item: any) => ({
            uid: String(item.uid),
            fullName: String(item.fullName),
            username: String(item.username || 'public_figure'),
            category: String(item.category || 'Public Figure'),
            followersLabel: String(item.followersLabel || 'Verified'),
            location: String(item.location || 'Worldwide'),
            bio: String(item.bio || ''),
            avatarUrl:
              typeof item.avatarUrl === 'string' && item.avatarUrl
                ? item.avatarUrl
                : DESTINATION_COVERS.defaultMountain,
            coverUrl:
              typeof item.coverUrl === 'string' && item.coverUrl
                ? item.coverUrl
                : DESTINATION_COVERS.swiss,
            isVerified: true,
            isPublicFigure: true,
          }))
      : []

    if (items.length > 0) {
      cachePublicFigures(items)
    }
    return items
  } catch {
    return []
  }
}
