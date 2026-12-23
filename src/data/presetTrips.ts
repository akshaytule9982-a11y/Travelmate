import { Trip } from '../types/travel';

export const PRESET_TRIPS: Trip[] = [
  {
    id: 'trip-tokyo-kyoto',
    title: 'Autumn in Japan: Tokyo & Kyoto',
    destination: 'Tokyo & Kyoto',
    country: 'Japan',
    startDate: '2026-11-04',
    endDate: '2026-11-12',
    coverImage: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=1200&q=80',
    currency: 'JPY',
    budgetTotal: 380000,
    travelStyle: 'Couple',
    days: [
      {
        dayNumber: 1,
        date: '2026-11-04',
        title: 'Arrival & Shibuya Cyberpunk Vibes',
        summary: 'Land at Haneda, check into hotel in Shinjuku, and explore Shibuya Scramble.',
        activities: [
          {
            id: 'act-1-1',
            time: '03:30 PM',
            title: 'Check-in at Hotel Gracery Shinjuku',
            category: 'lodging',
            location: 'Kabukicho, Shinjuku, Tokyo',
            cost: 0,
            notes: 'Show booking reference from phone. Godzilla head on 8th floor terrace.',
            bookingRef: 'GRC-89211',
            completed: true,
          },
          {
            id: 'act-1-2',
            time: '06:00 PM',
            title: 'Shibuya Crossing & Shibuya Sky Sunset',
            category: 'sightseeing',
            location: 'Shibuya Scramble Square, Tokyo',
            cost: 2500,
            notes: 'Rooftop observatory ticket reserved for 6:20 PM slot.',
            completed: true,
          },
          {
            id: 'act-1-3',
            time: '08:30 PM',
            title: 'Ichiran Ramen or Yakitori Alley (Omoide Yokocho)',
            category: 'food',
            location: 'Omoide Yokocho, Shinjuku',
            cost: 3200,
            notes: 'Cash only in traditional stalls. Order negima and cold draft beer.',
            completed: false,
          }
        ]
      },
      {
        dayNumber: 2,
        date: '2026-11-05',
        title: 'Senso-ji, Akihabara & TeamLab Borderless',
        summary: 'Traditional Edo culture in the morning, high-tech digital art in the afternoon.',
        activities: [
          {
            id: 'act-2-1',
            time: '08:00 AM',
            title: 'Senso-ji Temple & Nakamise Dori',
            category: 'culture',
            location: 'Asakusa, Taito City, Tokyo',
            cost: 0,
            notes: 'Arrive early before tourist crowds. Try freshly baked melonpan with ice cream.',
            completed: false,
          },
          {
            id: 'act-2-2',
            time: '12:30 PM',
            title: 'Katsu Lunch in Akihabara Electric Town',
            category: 'food',
            location: 'Akihabara, Chiyoda City',
            cost: 2200,
            notes: 'Visit retro arcades at Super Potato afterwards.',
            completed: false,
          },
          {
            id: 'act-2-3',
            time: '03:30 PM',
            title: 'teamLab Borderless at Azabudai Hills',
            category: 'sightseeing',
            location: 'Azabudai Hills, Minato City',
            cost: 4400,
            notes: 'Wear comfortable walking shoes. No high heels allowed.',
            bookingRef: 'TL-8849-JP',
            completed: false,
          },
          {
            id: 'act-2-4',
            time: '07:30 PM',
            title: 'Wagyu Teppanyaki Dinner in Ginza',
            category: 'food',
            location: 'Ginza 6-chome, Tokyo',
            cost: 14000,
            notes: 'Smart casual dress code.',
            completed: false,
          }
        ]
      },
      {
        dayNumber: 3,
        date: '2026-11-06',
        title: 'Shinkansen Bullet Train to Kyoto & Gion Evening',
        summary: 'Hop on the Tokaido Shinkansen, witness Mount Fuji from right side window.',
        activities: [
          {
            id: 'act-3-1',
            time: '09:00 AM',
            title: 'Shinkansen Nozomi (Tokyo -> Kyoto)',
            category: 'transport',
            location: 'Tokyo Station Track 14',
            cost: 13800,
            notes: 'Seats 14E & 14D booked (right side for Fuji view). Buy Ekiben bento box at station.',
            bookingRef: 'JR-EAST-923',
            completed: false,
          },
          {
            id: 'act-3-2',
            time: '02:00 PM',
            title: 'Check-in Traditional Ryokan Kyoto',
            category: 'lodging',
            location: 'Higashiyama Ward, Kyoto',
            cost: 0,
            notes: 'Tatami rooms with outdoor private onsen bath.',
            completed: false,
          },
          {
            id: 'act-3-3',
            time: '05:30 PM',
            title: 'Sunset Walk through Gion & Pontocho Alley',
            category: 'culture',
            location: 'Gion, Kyoto',
            cost: 5000,
            notes: 'Keep voice down on historic side streets. Spot geishas heading to tea houses.',
            completed: false,
          }
        ]
      },
      {
        dayNumber: 4,
        date: '2026-11-07',
        title: 'Fushimi Inari Torii Gates & Arashiyama Bamboo Grove',
        summary: 'Hike through 10,000 vermilion shrine gates and romantic bamboo forest.',
        activities: [
          {
            id: 'act-4-1',
            time: '06:30 AM',
            title: 'Fushimi Inari Taisha Early Sunrise Hike',
            category: 'adventure',
            location: 'Fushimi-ku, Kyoto',
            cost: 0,
            notes: 'Hiking to the summit takes about 2 hours. Morning mist is magical.',
            completed: false,
          },
          {
            id: 'act-4-2',
            time: '01:00 PM',
            title: 'Arashiyama Bamboo Forest & Tenryu-ji Garden',
            category: 'sightseeing',
            location: 'Ukyo Ward, Kyoto',
            cost: 800,
            notes: 'UNESCO World Heritage Zen garden.',
            completed: false,
          },
          {
            id: 'act-4-3',
            time: '03:30 PM',
            title: 'Matcha Soft Cream & Iwatayama Monkey Park',
            category: 'relaxation',
            location: 'Arashiyama, Kyoto',
            cost: 1100,
            notes: 'Overlooks Kyoto city skyline.',
            completed: false,
          }
        ]
      }
    ],
    expenses: [
      {
        id: 'exp-1',
        title: 'Shinkansen Tokyo to Kyoto (2 Passengers)',
        amount: 27600,
        currency: 'JPY',
        category: 'transport',
        date: '2026-10-10',
        paymentMethod: 'Card',
        notes: 'SmartEX App early bird discount',
        splitCount: 2
      },
      {
        id: 'exp-2',
        title: 'Ryokan Kyoto 2-Night Stay with Kaiseki Dinner',
        amount: 86000,
        currency: 'JPY',
        category: 'lodging',
        date: '2026-10-12',
        paymentMethod: 'Card',
        notes: 'Includes traditional multi-course dinner'
      },
      {
        id: 'exp-3',
        title: 'Suica IC Transit Card Reload',
        amount: 10000,
        currency: 'JPY',
        category: 'transport',
        date: '2026-11-04',
        paymentMethod: 'Mobile',
        notes: 'Apple Wallet digital Suica'
      },
      {
        id: 'exp-4',
        title: 'teamLab Borderless Tickets (2x)',
        amount: 8800,
        currency: 'JPY',
        category: 'activities',
        date: '2026-11-02',
        paymentMethod: 'Card'
      },
      {
        id: 'exp-5',
        title: 'First Night Shinjuku Yakitori & Drinks',
        amount: 6400,
        currency: 'JPY',
        category: 'food',
        date: '2026-11-04',
        paymentMethod: 'Cash',
        splitCount: 2
      }
    ],
    packingList: [
      { id: 'pk-1', name: 'Passports with 6+ mo validity', category: 'documents', packed: true, quantity: 2, isEssential: true },
      { id: 'pk-2', name: 'Visit Japan Web QR Code Saved Offline', category: 'documents', packed: true, quantity: 1, isEssential: true },
      { id: 'pk-3', name: 'Slip-on comfortable walking shoes (temples require shoe removal)', category: 'clothing', packed: true, quantity: 1, isEssential: true },
      { id: 'pk-4', name: 'Universal Plug Adapter (Type A/B)', category: 'electronics', packed: false, quantity: 2, isEssential: true },
      { id: 'pk-5', name: 'Portable Anker Power Bank (10,000mAh)', category: 'electronics', packed: true, quantity: 1, isEssential: true },
      { id: 'pk-6', name: 'eSIM QR Code / Pocket WiFi confirmation', category: 'electronics', packed: false, quantity: 1, isEssential: true },
      { id: 'pk-7', name: 'Warm lightweight layer / Uniqlo Heattech', category: 'clothing', packed: false, quantity: 3, isEssential: false },
      { id: 'pk-8', name: 'Coin purse (Japan is still very coin-heavy)', category: 'gear', packed: true, quantity: 1, isEssential: true },
      { id: 'pk-9', name: 'Prescription medication & travel pharmacy', category: 'health', packed: false, quantity: 1, isEssential: true },
      { id: 'pk-10', name: 'Compact travel umbrella', category: 'gear', packed: false, quantity: 1, isEssential: false },
    ],
    documents: [
      {
        id: 'doc-1',
        type: 'Flight',
        title: 'Tokyo Inbound Flight (JL 003)',
        confirmationCode: 'JL-9938A',
        provider: 'Japan Airlines',
        date: '2026-11-04 14:10',
        notes: 'Terminal 3 Haneda Airport. Baggage allowance: 2 x 23kg'
      },
      {
        id: 'doc-2',
        type: 'Hotel',
        title: 'Hotel Gracery Shinjuku (2 Nights)',
        confirmationCode: 'AG-918204',
        provider: 'Agoda',
        date: '2026-11-04 to 2026-11-06',
        notes: 'Standard Double Room, Non-smoking'
      },
      {
        id: 'doc-3',
        type: 'Train',
        title: 'JR Tokaido Shinkansen (Tokyo -> Kyoto)',
        confirmationCode: 'SMX-44912',
        provider: 'SmartEX JR Central',
        date: '2026-11-06 09:03',
        notes: 'Car 5, Seats 14E & 14D'
      },
      {
        id: 'doc-4',
        type: 'Insurance',
        title: 'World Nomads Worldwide Travel Policy',
        confirmationCode: 'WN-POL-2026-9',
        provider: 'World Nomads',
        date: '2026-11-04 to 2026-11-12',
        notes: '24/7 Assistance hotline: +1 800 555 0199'
      }
    ],
    guide: {
      timezone: 'JST (UTC+9)',
      currency: 'Japanese Yen (¥ JPY)',
      voltage: '100V, 50/60Hz',
      plugTypes: ['Type A (two flat pins)', 'Type B'],
      tippingCulture: 'Strictly NO tipping. Great service is standard; leaving cash can cause confusion.',
      emergencyContacts: [
        { label: 'Police', number: '110', description: 'National emergency police dispatch' },
        { label: 'Ambulance & Fire', number: '119', description: 'Medical emergency & fire rescue' },
        { label: 'Japan Helpline (English)', number: '0570-000-911', description: '24-hour nationwide English support' },
        { label: 'Tokyo Tourist Info', number: '+81 3-5321-3077', description: 'English tourist concierge' }
      ],
      topTips: [
        'Trash cans are rare in public; carry a small plastic bag in your daypack for trash.',
        'Stand on the LEFT of escalators in Tokyo, but on the RIGHT in Kyoto and Osaka.',
        'Keep voice low on trains and subways; switch your phone to silent (manner mode).',
        '7-Eleven, Lawson, and FamilyMart have delicious fresh meals and free ATMs accepting foreign cards.'
      ],
      mustTryFoods: [
        { name: 'Tonkotsu Ramen', desc: 'Rich 18-hour pork broth with fresh springy noodles & chashu.' },
        { name: 'Takoyaki', desc: 'Crispy piping-hot batter balls filled with tender octopus morsels.' },
        { name: 'Kaiseki Ryori', desc: 'Traditional multi-course feast celebrating seasonal Japanese ingredients.' },
        { name: 'Matcha Parfait in Uji', desc: 'Artisanal green tea soft serve with warabi mochi and red bean.' }
      ],
      phrases: [
        { phrase: 'Konnichiwa', translation: 'Hello / Good afternoon', pronunciation: 'kohn-nee-chee-wah', category: 'Greetings', langCode: 'ja-JP' },
        { phrase: 'Arigatou gozaimasu', translation: 'Thank you very much (polite)', pronunciation: 'ah-ree-gah-toh go-zy-mahs', category: 'Greetings', langCode: 'ja-JP' },
        { phrase: 'Sumimasen', translation: 'Excuse me / Sorry / Pardon', pronunciation: 'soo-mee-mah-sen', category: 'Greetings', langCode: 'ja-JP' },
        { phrase: 'Kore o kudasai', translation: 'Please give me this one', pronunciation: 'koh-reh oh koo-dah-sigh', category: 'Dining', langCode: 'ja-JP' },
        { phrase: 'O-kaikei o onegaishimasu', translation: 'Check/bill, please', pronunciation: 'oh-kai-kay oh oh-neh-guy-she-mahs', category: 'Dining', langCode: 'ja-JP' },
        { phrase: 'Eigo ga hanasemasu ka?', translation: 'Do you speak English?', pronunciation: 'ay-goh gah hah-nah-seh-mahs kah', category: 'Directions', langCode: 'ja-JP' },
        { phrase: 'Tasukete kudasai!', translation: 'Please help me! (Emergency)', pronunciation: 'tah-soo-keh-teh koo-dah-sigh', category: 'Emergency', langCode: 'ja-JP' },
        { phrase: 'Ikura desu ka?', translation: 'How much is it?', pronunciation: 'ee-koo-rah des kah', category: 'Numbers & Shopping', langCode: 'ja-JP' }
      ]
    }
  },
  {
    id: 'trip-amalfi-coast',
    title: 'Dreamy Amalfi Coast & Capri',
    destination: 'Positano, Amalfi & Capri',
    country: 'Italy',
    startDate: '2026-06-12',
    endDate: '2026-06-18',
    coverImage: 'https://images.unsplash.com/photo-1533105079780-92b9be482077?auto=format&fit=crop&w=1200&q=80',
    currency: 'EUR',
    budgetTotal: 3200,
    travelStyle: 'Couple',
    days: [
      {
        dayNumber: 1,
        date: '2026-06-12',
        title: 'Arrival in Naples & Drive to Positano',
        summary: 'Scenic cliffside drive into Positano, sunset Spritz at Franco’s Bar.',
        activities: [
          {
            id: 'act-a1',
            time: '11:00 AM',
            title: 'Private Driver Pick-up from Naples Centrale',
            category: 'transport',
            location: 'Naples, Italy',
            cost: 130,
            notes: 'Stop at viewpoint in Sorrento for fresh lemon granita.',
            completed: false
          },
          {
            id: 'act-a2',
            time: '02:30 PM',
            title: 'Check-in at Villa Rosa Positano',
            category: 'lodging',
            location: 'Via Cristoforo Colombo, Positano',
            cost: 0,
            notes: 'Private balcony facing the cascading pastel houses.',
            completed: false
          },
          {
            id: 'act-a3',
            time: '06:30 PM',
            title: 'Aperitivo at Franco’s Bar',
            category: 'relaxation',
            location: 'Le Sirenuse, Positano',
            cost: 45,
            notes: 'No reservations accepted; arrive 20 mins prior to opening for best sea view table.',
            completed: false
          }
        ]
      },
      {
        dayNumber: 2,
        date: '2026-06-13',
        title: 'Private Boat Day to Capri & Blue Grotto',
        summary: 'Sail around the Faraglioni rocks, swim in crystal turquoise bays.',
        activities: [
          {
            id: 'act-a4',
            time: '09:30 AM',
            title: 'Board Gozzo Boat at Positano Pier',
            category: 'adventure',
            location: 'Spiaggia Grande, Positano',
            cost: 420,
            notes: 'Skipper Giovanni + prosecco and fresh fruit platter included.',
            completed: false
          },
          {
            id: 'act-a5',
            time: '01:30 PM',
            title: 'Seaside Lunch at La Fontelina Capri',
            category: 'food',
            location: 'Faraglioni, Capri',
            cost: 150,
            notes: 'Spaghetti alle vongole (clams) and chilled Greco di Tufo wine.',
            completed: false
          }
        ]
      }
    ],
    expenses: [
      {
        id: 'exp-a1',
        title: 'Private Capri Gozzo Boat Charter',
        amount: 420,
        currency: 'EUR',
        category: 'activities',
        date: '2026-05-20',
        paymentMethod: 'Card',
        notes: 'Deposit paid'
      },
      {
        id: 'exp-a2',
        title: 'Positano Cliffside Suite (3 Nights)',
        amount: 1450,
        currency: 'EUR',
        category: 'lodging',
        date: '2026-05-15',
        paymentMethod: 'Card'
      }
    ],
    packingList: [
      { id: 'pka-1', name: 'Passports & International Driving Permit', category: 'documents', packed: true, quantity: 2, isEssential: true },
      { id: 'pka-2', name: 'Reef-safe biodegradable sunscreen SPF 50', category: 'toiletries', packed: false, quantity: 1, isEssential: true },
      { id: 'pka-3', name: 'Non-slip water shoes / boat shoes', category: 'clothing', packed: false, quantity: 1, isEssential: true },
      { id: 'pka-4', name: 'Polarized sunglasses for Mediterranean glare', category: 'gear', packed: true, quantity: 1, isEssential: true },
      { id: 'pka-5', name: 'Linen shirts & summer dresses', category: 'clothing', packed: false, quantity: 4, isEssential: false },
      { id: 'pka-6', name: 'Waterproof phone pouch for boat trips', category: 'electronics', packed: true, quantity: 1, isEssential: true }
    ],
    documents: [
      {
        id: 'doc-a1',
        type: 'Hotel',
        title: 'Villa Rosa Positano Suite',
        confirmationCode: 'IT-VR-5501',
        provider: 'Villa Rosa',
        date: '2026-06-12 to 2026-06-15',
        notes: 'Includes rooftop breakfast buffet daily'
      }
    ],
    guide: {
      timezone: 'CEST (UTC+2)',
      currency: 'Euro (€ EUR)',
      voltage: '230V, 50Hz',
      plugTypes: ['Type C', 'Type F', 'Type L'],
      tippingCulture: 'Coperto (cover charge) is often included in bill. Rounding up 5-10% for exceptional dining is appreciated.',
      emergencyContacts: [
        { label: 'Carabinieri / Police', number: '112', description: 'European universal emergency' },
        { label: 'Medical Emergency', number: '118', description: 'Ambulance service' },
        { label: 'Coast Guard', number: '1530', description: 'Maritime emergency rescue' }
      ],
      topTips: [
        'Pack light! Amalfi towns involve hundreds of stone steps and narrow alleys where cars cannot enter.',
        'Take ferries between towns whenever possible instead of buses to avoid cliffside traffic and motion sickness.',
        'Savor authentic Limoncello made from giant Sorrento lemons served ice-cold after dinner.'
      ],
      mustTryFoods: [
        { name: 'Scialatielli ai Frutti di Mare', desc: 'Thick fresh handmade pasta ribbons loaded with local clams, mussels & calamari.' },
        { name: 'Delizia al Limone', desc: 'Fluffy sponge dome bathed in fragrant Amalfi lemon cream and limoncello syrup.' },
        { name: 'Caprese Salad', desc: 'Bufala campana mozzarella with sun-ripened tomatoes and freshly torn basil leaves.' }
      ],
      phrases: [
        { phrase: 'Buongiorno', translation: 'Good morning / Hello', pronunciation: 'bwon-JOHR-noh', category: 'Greetings', langCode: 'it-IT' },
        { phrase: 'Grazie mille', translation: 'Thank you very much', pronunciation: 'GRAHT-see-eh MEEL-leh', category: 'Greetings', langCode: 'it-IT' },
        { phrase: 'Per favore', translation: 'Please', pronunciation: 'pehr fah-VOH-reh', category: 'Greetings', langCode: 'it-IT' },
        { phrase: 'Il conto, per favore', translation: 'The bill, please', pronunciation: 'eel KOHN-toh pehr fah-VOH-reh', category: 'Dining', langCode: 'it-IT' },
        { phrase: 'Un tavolo per due', translation: 'A table for two', pronunciation: 'oon TAH-voh-loh pehr DOO-eh', category: 'Dining', langCode: 'it-IT' },
        { phrase: 'Dov’è la spiaggia?', translation: 'Where is the beach?', pronunciation: 'doh-VEH lah spee-AH-jah', category: 'Directions', langCode: 'it-IT' },
        { phrase: 'Aiuto!', translation: 'Help! (Emergency)', pronunciation: 'ah-YOO-toh', category: 'Emergency', langCode: 'it-IT' }
      ]
    }
  },
  {
    id: 'trip-swiss-alps',
    title: 'Swiss Alps: Zermatt & Lauterbrunnen',
    destination: 'Interlaken, Zermatt & Lauterbrunnen',
    country: 'Switzerland',
    startDate: '2026-08-20',
    endDate: '2026-08-27',
    coverImage: 'https://images.unsplash.com/photo-1530122037265-a5f1f91d3b99?auto=format&fit=crop&w=1200&q=80',
    currency: 'CHF',
    budgetTotal: 4500,
    travelStyle: 'Adventure',
    days: [
      {
        dayNumber: 1,
        date: '2026-08-20',
        title: 'Arrival in Lauterbrunnen Valley of 72 Waterfalls',
        summary: 'Scenic cogwheel train ride into the breathtaking glacial valley.',
        activities: [
          {
            id: 'act-s1',
            time: '12:00 PM',
            title: 'Swiss Travel Pass Validation & Train from Zurich Airport',
            category: 'transport',
            location: 'Zurich HB to Lauterbrunnen',
            cost: 0,
            notes: 'Covered by 8-Day Swiss Travel Pass.',
            completed: false
          },
          {
            id: 'act-s2',
            time: '03:30 PM',
            title: 'Staubbach Falls Waterfall Walk',
            category: 'sightseeing',
            location: 'Lauterbrunnen',
            cost: 0,
            notes: '300m cascading falls right beside the alpine chalets.',
            completed: false
          },
          {
            id: 'act-s3',
            time: '07:00 PM',
            title: 'Swiss Fondue Dinner at Hotel Oberland',
            category: 'food',
            location: 'Lauterbrunnen village',
            cost: 65,
            notes: 'Gruyère & Emmental blend with warm crusty bread & potatoes.',
            completed: false
          }
        ]
      }
    ],
    expenses: [
      {
        id: 'exp-s1',
        title: '8-Day Swiss Travel Pass (1st Class)',
        amount: 820,
        currency: 'CHF',
        category: 'transport',
        date: '2026-07-01',
        paymentMethod: 'Card',
        notes: 'Includes unlimited trains, panoramic boats & 50% mountain cable cars'
      }
    ],
    packingList: [
      { id: 'pks-1', name: 'Waterproof Gore-Tex hiking boots', category: 'gear', packed: true, quantity: 1, isEssential: true },
      { id: 'pks-2', name: 'Merino wool base layers', category: 'clothing', packed: false, quantity: 2, isEssential: true },
      { id: 'pks-3', name: 'Swiss Travel Pass QR codes in SBB Mobile App', category: 'documents', packed: true, quantity: 1, isEssential: true },
      { id: 'pks-4', name: 'Collapsible trekking poles', category: 'gear', packed: false, quantity: 1, isEssential: false }
    ],
    documents: [
      {
        id: 'doc-s1',
        type: 'Train',
        title: '8-Day Swiss Travel Pass Consecutive',
        confirmationCode: 'SBB-STP-9019',
        provider: 'SBB Swiss Federal Railways',
        date: '2026-08-20',
        notes: 'Mobile QR code on SBB app'
      }
    ],
    guide: {
      timezone: 'CEST (UTC+2)',
      currency: 'Swiss Franc (CHF)',
      voltage: '230V, 50Hz',
      plugTypes: ['Type J (unique 3-pin hex)', 'Type C'],
      tippingCulture: 'Service is legally included in all prices. Tipping 5-10% is voluntary for great hospitality.',
      emergencyContacts: [
        { label: 'General Emergency', number: '112', description: 'Police & ambulance central' },
        { label: 'Rega Mountain Air Rescue', number: '1414', description: 'Helicopter mountain rescue' },
        { label: 'Police', number: '117', description: 'Direct police' }
      ],
      topTips: [
        'Download the official SBB Mobile app for live train platform transfers and mountain cable car schedules.',
        'Tap water from public fountains in Switzerland is pristine glacier water and 100% drinkable; bring a refillable bottle.',
        'Weather in the high Alps changes rapidly; always pack a windproof/waterproof shell even on bright sunny mornings.'
      ],
      mustTryFoods: [
        { name: 'Käsefondue', desc: 'Bubbling pot of molten Gruyère & Vacherin cheese with white wine & garlic.' },
        { name: 'Rösti', desc: 'Crisp golden pan-fried grated potato pancake topped with fried egg and smoked speck.' },
        { name: 'Swiss Dark Chocolate', desc: 'Artisanal single-origin bean-to-bar truffles made with fresh alpine milk.' }
      ],
      phrases: [
        { phrase: 'Grüezi', translation: 'Hello (Swiss German)', pronunciation: 'GROO-et-see', category: 'Greetings', langCode: 'de-CH' },
        { phrase: 'Merci vilmal', translation: 'Thank you very much', pronunciation: 'mehr-SEE feel-mahl', category: 'Greetings', langCode: 'de-CH' },
        { phrase: 'Bitte', translation: 'Please / You are welcome', pronunciation: 'BIT-teh', category: 'Greetings', langCode: 'de-CH' },
        { phrase: 'Die Rechnung, bitte', translation: 'The bill, please', pronunciation: 'dee REKH-noong BIT-teh', category: 'Dining', langCode: 'de-DE' },
        { phrase: 'Hilfe!', translation: 'Help! (Emergency)', pronunciation: 'HIL-feh', category: 'Emergency', langCode: 'de-DE' }
      ]
    }
  }
];
