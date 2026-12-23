export interface TripMedia {
  id: string;
  type: 'photo' | 'video';
  url: string;
  poster?: string;
  caption: string;
  timestamp?: string;
  location?: string;
}

export interface TripHighlight {
  tripId: string;
  title: string;
  destination: string;
  country: string;
  state?: string;
  dates: string;
  coverImage: string;
  color: string;
  altitude?: string;
  summary: string;
  highlights: string[];
  media: TripMedia[];
}

export const INITIAL_TRIP_HIGHLIGHTS: Record<string, TripHighlight> = {
  kedarnath: {
    tripId: 'kedarnath',
    title: 'Kedarnath Yatra: Himalayan Pilgrimage',
    destination: 'Kedarnath Temple',
    country: 'India',
    state: 'Uttarakhand',
    dates: '16 Nov - 20 Nov 2024',
    coverImage: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?w=1000&q=80',
    color: '#00C6FF',
    altitude: '3,584m (11,760 ft)',
    summary: 'A breathtaking spiritual trek across snow-capped peaks of Garhwal Himalayas to the ancient Kedarnath Shrine.',
    highlights: [
      'Gaurikund to Kedarnath 16km scenic mountain trail',
      'Morning Aarti Darshan at -5°C under snow peaks',
      'Mandakini river valley morning mist and golden sunrise',
      'Bhairavnath temple ridge panorama at 3,750m'
    ],
    media: [
      {
        id: 'keda-1',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?w=1200&q=85',
        caption: 'Kedarnath Temple glowing at night against the starlit Himalayan peaks',
        timestamp: '19 Nov 2024 • 07:45 PM',
        location: 'Kedarnath Temple, Uttarakhand'
      },
      {
        id: 'keda-2',
        type: 'video',
        url: 'https://assets.mixkit.co/videos/preview/mixkit-flying-over-snow-covered-mountain-peaks-41551-large.mp4',
        poster: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=1000&q=80',
        caption: 'Aerial helicopter flight over snow-capped Himalayan ranges',
        timestamp: '18 Nov 2024 • 11:20 AM',
        location: 'Garhwal Himalayas'
      },
      {
        id: 'keda-3',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1544735716-392fe2489ffa?w=1200&q=85',
        caption: 'Devotees and glowing temple lights in the crisp freezing morning air',
        timestamp: '20 Nov 2024 • 05:30 AM',
        location: 'Main Temple Courtyard'
      },
      {
        id: 'keda-4',
        type: 'video',
        url: 'https://assets.mixkit.co/videos/preview/mixkit-clouds-and-blue-sky-over-mountain-peaks-42996-large.mp4',
        poster: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=1000&q=80',
        caption: 'Pristine mountain clouds moving over the sacred Mandakini river',
        timestamp: '19 Nov 2024 • 02:15 PM',
        location: 'Sonprayag Valley'
      },
      {
        id: 'keda-5',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1544735716-392fe2489ffa?w=1200&q=85',
        caption: 'Crossing hanging bridges over roaring glacial waterfalls on the trail',
        timestamp: '18 Nov 2024 • 09:40 AM',
        location: 'Jungle Chatti, 16km Trek Trail'
      },
      {
        id: 'keda-6',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?w=1200&q=85',
        caption: 'Sacred stone Nandi facing the ancient temple sanctum',
        timestamp: '20 Nov 2024 • 06:10 AM',
        location: 'Kedarnath Temple'
      }
    ]
  },
  pune: {
    tripId: 'pune',
    title: 'Pune: Home Base & Sahyadri Trails',
    destination: 'Pune (Home Base)',
    country: 'India',
    state: 'Maharashtra',
    dates: 'Permanent Basecamp',
    coverImage: 'https://images.unsplash.com/photo-1572979241487-79cb24e9937d?w=1000&q=80',
    color: '#00FF88',
    altitude: '560m',
    summary: 'The cultural capital of Maharashtra and launchpad for all expeditions across the Western Ghats.',
    highlights: [
      'Historic Shaniwar Wada Maratha fort ramparts',
      'Sinhagad Fort sunrise trek and pithla bhakri',
      'Tamhini Ghat monsoon waterfall drives',
      'Expedition planning hub & travel gear prep'
    ],
    media: [
      {
        id: 'pune-1',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1572979241487-79cb24e9937d?w=1200&q=85',
        caption: 'Historic Shaniwar Wada palace fortress gates',
        timestamp: 'Home Base',
        location: 'Old Pune, Maharashtra'
      },
      {
        id: 'pune-2',
        type: 'video',
        url: 'https://assets.mixkit.co/videos/preview/mixkit-aerial-view-of-city-traffic-at-night-42848-large.mp4',
        poster: 'https://images.unsplash.com/photo-1567157577867-05ccb1388e66?w=1000&q=80',
        caption: 'Evening lights and bustling energy across the Deccan plateau',
        timestamp: 'Sunset',
        location: 'Pune Skyline'
      },
      {
        id: 'pune-3',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1600100397608-f010f4439c76?w=1200&q=85',
        caption: 'Green lush Sahyadri ridge hike overlooking Khadakwasla backwaters',
        timestamp: 'Weekend Trek',
        location: 'Western Ghats, Pune'
      }
    ]
  },
  iceland: {
    tripId: 'iceland',
    title: 'Iceland: Land of Fire, Ice & Aurora',
    destination: 'Reykjavik & Ring Road',
    country: 'Iceland',
    dates: '12 Feb - 19 Feb 2024',
    coverImage: 'https://images.unsplash.com/photo-1504893524553-b855bce32c67?w=1000&q=80',
    color: '#00C6FF',
    summary: 'Chasing the Northern Lights, crystal ice caves, and roaring volcanic geysers along the South Coast.',
    highlights: [
      'Vibrant Aurora Borealis dancing over Kirkjufell',
      'Exploring crystal blue ice caves in Vatnajökull glacier',
      'Black sand beaches and diamond glacial chunks at Jökulsárlón',
      'Relaxing in the mineral-rich geothermal Blue Lagoon'
    ],
    media: [
      {
        id: 'ice-1',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1504893524553-b855bce32c67?w=1200&q=85',
        caption: 'Vivid emerald Northern Lights illuminating the snowy night sky',
        timestamp: '14 Feb 2024',
        location: 'Kirkjufell, Iceland'
      },
      {
        id: 'ice-2',
        type: 'video',
        url: 'https://assets.mixkit.co/videos/preview/mixkit-green-aurora-borealis-in-the-night-sky-41487-large.mp4',
        poster: 'https://images.unsplash.com/photo-1517411032315-54ef2cb783bb?w=1000&q=80',
        caption: 'Live aurora borealis wave time-lapse in sub-zero wilderness',
        timestamp: '15 Feb 2024',
        location: 'Thingvellir National Park'
      },
      {
        id: 'ice-3',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1529963183134-61a90db47eaf?w=1200&q=85',
        caption: 'Glacier ice blocks gleaming like diamonds on black volcanic sand',
        timestamp: '16 Feb 2024',
        location: 'Diamond Beach, South Iceland'
      },
      {
        id: 'ice-4',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=1200&q=85',
        caption: 'Walking behind the roaring mist of Seljalandsfoss waterfall',
        timestamp: '17 Feb 2024',
        location: 'Seljalandsfoss, Iceland'
      }
    ]
  },
  france: {
    tripId: 'france',
    title: 'Paris & Provence Romance',
    destination: 'Paris & Côte d’Azur',
    country: 'France',
    dates: '20 May - 28 May 2024',
    coverImage: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?w=1000&q=80',
    color: '#38BDF8',
    summary: 'Golden hour at the Eiffel Tower, Seine River cruise, and lavender fields of Provence.',
    highlights: [
      'Sunset over the Eiffel Tower from Trocadéro',
      'Masterpieces at the Louvre and Musée d’Orsay',
      'Charming cobblestone streets and cafés in Montmartre',
      'Scenic cliffside drives along the French Riviera'
    ],
    media: [
      {
        id: 'fr-1',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?w=1200&q=85',
        caption: 'Golden sunset casting amber glow over the Eiffel Tower',
        timestamp: '22 May 2024',
        location: 'Paris, France'
      },
      {
        id: 'fr-2',
        type: 'video',
        url: 'https://assets.mixkit.co/videos/preview/mixkit-sunset-over-a-city-skyline-42999-large.mp4',
        poster: 'https://images.unsplash.com/photo-1522093007474-d86e9bf7ba6f?w=1000&q=80',
        caption: 'Twilight river boat cruise under Parisian stone bridges',
        timestamp: '23 May 2024',
        location: 'Seine River, Paris'
      },
      {
        id: 'fr-3',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1499856871958-5b9627545d1a?w=1200&q=85',
        caption: 'Artisan bakery morning café au lait and warm pain au chocolat',
        timestamp: '24 May 2024',
        location: 'Montmartre, Paris'
      }
    ]
  },
  dubai: {
    tripId: 'dubai',
    title: 'Dubai: Futuristic Skyline & Desert Dunes',
    destination: 'Dubai & Abu Dhabi',
    country: 'UAE',
    dates: '05 Dec - 10 Dec 2024',
    coverImage: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?w=1000&q=80',
    color: '#00C6FF',
    summary: 'Ultra-modern skyscrapers, red sand desert dune bashing, and Marina yacht sunsets.',
    highlights: [
      'Viewing platform at Burj Khalifa level 148',
      'Thrilling 4x4 dune bashing and bedouin camp barbecue',
      'Dubai Mall fountain choreography with night lights',
      'Sheikh Zayed Grand Mosque architectural tour'
    ],
    media: [
      {
        id: 'dxb-1',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?w=1200&q=85',
        caption: 'Burj Khalifa piercing the morning fog above Downtown Dubai',
        timestamp: '06 Dec 2024',
        location: 'Downtown Dubai'
      },
      {
        id: 'dxb-2',
        type: 'video',
        url: 'https://assets.mixkit.co/videos/preview/mixkit-aerial-view-of-sand-dunes-in-a-desert-41552-large.mp4',
        poster: 'https://images.unsplash.com/photo-1451337516015-6b6e9a44a8a3?w=1000&q=80',
        caption: 'Sunset quad bike ride over golden rippling dunes',
        timestamp: '08 Dec 2024',
        location: 'Lahbab Red Dunes, Dubai'
      },
      {
        id: 'dxb-3',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1518684079-3c830dcef090?w=1200&q=85',
        caption: 'Evening reflections of illuminated luxury towers along the Marina',
        timestamp: '09 Dec 2024',
        location: 'Dubai Marina'
      }
    ]
  },
  bali: {
    tripId: 'bali',
    title: 'Bali: Tropical Sanctuaries & Surf',
    destination: 'Bali (Ubud & Uluwatu)',
    country: 'Indonesia',
    dates: '01 Aug - 08 Aug 2024',
    coverImage: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?w=1000&q=80',
    color: '#00C6FF',
    summary: 'Emerald jungle rice terraces, cliffside ocean temples, and tranquil island sunsets.',
    highlights: [
      'Tegallalang rice terraces sunrise photography',
      'Kecak fire dance at Uluwatu sea cliff temple',
      'Sacred monkey forest sanctuary in Ubud',
      'Snorkeling with sea turtles in Nusa Penida'
    ],
    media: [
      {
        id: 'bali-1',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?w=1200&q=85',
        caption: 'Ancient carved gates framed by lush tropical jungle and palm trees',
        timestamp: '02 Aug 2024',
        location: 'Ubud, Bali'
      },
      {
        id: 'bali-2',
        type: 'video',
        url: 'https://assets.mixkit.co/videos/preview/mixkit-drone-view-of-a-tropical-beach-and-palms-41553-large.mp4',
        poster: 'https://images.unsplash.com/photo-1518548419970-58e3b4079ab2?w=1000&q=80',
        caption: 'Turquoise ocean waves breaking against dramatic Uluwatu limestone cliffs',
        timestamp: '04 Aug 2024',
        location: 'Uluwatu Cliffs, Bali'
      },
      {
        id: 'bali-3',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1555400038-63f5ba517a47?w=1200&q=85',
        caption: 'Traditional holy water purification at Tirta Empul spring temple',
        timestamp: '06 Aug 2024',
        location: 'Tirta Empul, Bali'
      }
    ]
  },
  thailand: {
    tripId: 'thailand',
    title: 'Thailand: Temples & Island Lagoons',
    destination: 'Bangkok & Phi Phi Islands',
    country: 'Thailand',
    dates: '14 Jan - 22 Jan 2025',
    coverImage: 'https://images.unsplash.com/photo-1552465011-b4e21bf6e79a?w=1000&q=80',
    color: '#38BDF8',
    summary: 'Golden stupas of Bangkok, street food night markets, and turquoise island lagoons.',
    highlights: [
      'Wat Pho reclining Buddha and Grand Palace architecture',
      'Longtail boat island hopping in Maya Bay',
      'Night tuk-tuk street food tour through Chinatown',
      'Sunset kayak through hidden sea caves in Phang Nga'
    ],
    media: [
      {
        id: 'thai-1',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1552465011-b4e21bf6e79a?w=1200&q=85',
        caption: 'Towering karst cliffs rising out of crystal emerald water in Maya Bay',
        timestamp: '16 Jan 2025',
        location: 'Phi Phi Islands'
      },
      {
        id: 'thai-2',
        type: 'video',
        url: 'https://assets.mixkit.co/videos/preview/mixkit-waves-coming-to-the-beach-5016-large.mp4',
        poster: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1000&q=80',
        caption: 'Gentle waves rolling onto powdery white tropical sand beach',
        timestamp: '18 Jan 2025',
        location: 'Railay Beach, Krabi'
      },
      {
        id: 'thai-3',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1563492065599-3520f775eeed?w=1200&q=85',
        caption: 'Wat Arun Temple of Dawn shining with intricate porcelain mosaics',
        timestamp: '20 Jan 2025',
        location: 'Bangkok, Thailand'
      }
    ]
  },
  australia: {
    tripId: 'australia',
    title: 'Australia: Sydney Harbour & Coastal Treks',
    destination: 'Sydney & Blue Mountains',
    country: 'Australia',
    dates: '10 Mar - 18 Mar 2024',
    coverImage: 'https://images.unsplash.com/photo-1506973035872-a4ec16b8e8d9?w=1000&q=80',
    color: '#38BDF8',
    summary: 'Sailing across Sydney Harbour, exploring the Great Barrier Reef, and coastal trails.',
    highlights: [
      'Sydney Opera House sunset drinks and harbour lights',
      'Snorkeling with tropical fish and turtles at Barrier Reef',
      'Echo Point cliff lookout at Three Sisters in Blue Mountains',
      'Morning surf and ocean pool swim at Bondi Beach'
    ],
    media: [
      {
        id: 'aus-1',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1506973035872-a4ec16b8e8d9?w=1200&q=85',
        caption: 'Iconic Sydney Opera House sails framed against deep blue harbour waters',
        timestamp: '12 Mar 2024',
        location: 'Sydney Harbour, Australia'
      },
      {
        id: 'aus-2',
        type: 'video',
        url: 'https://assets.mixkit.co/videos/preview/mixkit-aerial-view-of-a-beautiful-coral-reef-41554-large.mp4',
        poster: 'https://images.unsplash.com/photo-1544551763-46a013bb70d5?w=1000&q=80',
        caption: 'Snorkeling over pristine outer reef corals and ocean marine life',
        timestamp: '14 Mar 2024',
        location: 'Great Barrier Reef'
      },
      {
        id: 'aus-3',
        type: 'photo',
        url: 'https://images.unsplash.com/photo-1523482580672-f109ba8cb9be?w=1200&q=85',
        caption: 'Spectacular sandstone cliffs along the Bondi to Bronte coastal path',
        timestamp: '16 Mar 2024',
        location: 'Bondi Beach, Sydney'
      }
    ]
  }
};

const STORAGE_KEY = 'travelmate_trip_highlights_v2';

/**
 * Load all highlights, merging built-in presets with user-added media from localStorage
 */
export function getTripHighlights(): Record<string, TripHighlight> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...INITIAL_TRIP_HIGHLIGHTS, ...parsed };
    }
  } catch (e) {
    console.warn('Failed to load stored trip highlights', e);
  }
  return INITIAL_TRIP_HIGHLIGHTS;
}

/**
 * Save updated highlights to localStorage
 */
export function saveTripHighlight(highlight: TripHighlight) {
  try {
    const existing = getTripHighlights();
    const updated = {
      ...existing,
      [highlight.tripId]: highlight
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn('Failed to save trip highlight', e);
  }
}

/**
 * Add a new photo or video to a trip's highlight
 */
export function addMediaToTripHighlight(
  tripId: string,
  mediaItem: Omit<TripMedia, 'id'>,
  fallbackPlaceName?: string
): TripHighlight {
  const highlights = getTripHighlights();
  let current = highlights[tripId];

  if (!current) {
    // Generate new highlight container for custom pinned places
    current = {
      tripId,
      title: `${fallbackPlaceName || 'Trip'} Memories`,
      destination: fallbackPlaceName || 'Travel Destination',
      country: 'Travel',
      dates: 'Memories',
      coverImage: mediaItem.url,
      color: '#00C6FF',
      summary: `Travel highlights, photos and recorded videos from ${fallbackPlaceName || 'the journey'}.`,
      highlights: ['Added to Journey Highlights'],
      media: []
    };
  }

  const newMedia: TripMedia = {
    ...mediaItem,
    id: `media-${Date.now()}`
  };

  const updated: TripHighlight = {
    ...current,
    media: [newMedia, ...current.media],
    coverImage: mediaItem.type === 'photo' ? mediaItem.url : current.coverImage
  };

  saveTripHighlight(updated);
  return updated;
}
