export type LocalGuideStopRole = 'nearby_region' | 'enroute' | 'sightseeing';

export type LocalGuideStopSuggestion = {
  id: string;
  name: string;
  role: LocalGuideStopRole;
  stopType: 'destination' | 'sightseeing';
  stayDays: number;
  whyVisit: string;
  distanceHint?: string;
};

export type LocalGuideCorridorPreset = {
  id: string;
  label: string;
  summary: string;
  stops: Array<{
    name: string;
    stopType: 'destination' | 'sightseeing';
    stayDays: number;
  }>;
};

export type LocalGuideBrief = {
  destination: string;
  headline: string;
  experienceSummary: string;
  idealDaysRange: string;
  bestMonths: string;
  permitsAndDocs: string;
  beginnerTips: string[];
  localFoods: string[];
  recommendedCorridors: LocalGuideCorridorPreset[];
  suggestedStops: LocalGuideStopSuggestion[];
  source: 'curated' | 'ai';
};

function looksLikeHtmlPayload(raw: string): boolean {
  const t = raw.trimStart().toLowerCase();
  return t.startsWith('<!doctype') || t.startsWith('<html') || t.startsWith('<head') || t.startsWith('<body');
}

function normalizePlaceKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function isFromWestOrSouthIndia(origin: string): boolean {
  return /\b(pune|mumbai|thane|nashik|nagpur|ahmedabad|surat|vadodara|rajkot|bangalore|bengaluru|hyderabad|chennai|kochi|goa|indore|bhopal)\b/i.test(
    origin
  );
}

export function getInstantLocalGuide(originRaw: string, destinationRaw: string): LocalGuideBrief | null {
  const destNorm = normalizePlaceKey(destinationRaw);
  const origin = originRaw.trim() || 'Pune';
  if (destNorm.length < 3) return null;

  // 1. LEH LADAKH (Flagship beginner local-guide experience)
  if (/\b(leh|ladakh|pangong|nubra|khardung)\b/.test(destNorm)) {
    const westOrSouth = isFromWestOrSouthIndia(origin);
    const corridors: LocalGuideCorridorPreset[] = westOrSouth
      ? [
          {
            id: 'ladakh_rajasthan_manali',
            label: 'Rajasthan + Manali + Leh Explorer',
            summary: 'Turn the north-bound highway into a royal + mountain journey via Udaipur/Jaipur & Manali',
            stops: [
              { name: 'Jaipur (Rajasthan Stopover)', stopType: 'sightseeing', stayDays: 1 },
              { name: 'Manali & Atal Tunnel', stopType: 'destination', stayDays: 2 },
              { name: 'Jispa (Acclimatization Halt)', stopType: 'sightseeing', stayDays: 1 },
              { name: 'Leh Ladakh', stopType: 'destination', stayDays: 3 },
              { name: 'Nubra Valley', stopType: 'sightseeing', stayDays: 1 },
              { name: 'Pangong Lake', stopType: 'sightseeing', stayDays: 1 },
            ],
          },
          {
            id: 'ladakh_manali_srinagar',
            label: 'Manali In → Leh → Srinagar Out Loop',
            summary: 'Classic beginner circuit: climb gradually via Manali & return via scenic Kargil & Srinagar',
            stops: [
              { name: 'Manali & Atal Tunnel', stopType: 'destination', stayDays: 2 },
              { name: 'Jispa (Acclimatization Halt)', stopType: 'sightseeing', stayDays: 1 },
              { name: 'Leh Ladakh', stopType: 'destination', stayDays: 3 },
              { name: 'Nubra Valley', stopType: 'sightseeing', stayDays: 1 },
              { name: 'Pangong Lake', stopType: 'sightseeing', stayDays: 1 },
              { name: 'Srinagar', stopType: 'sightseeing', stayDays: 1 },
            ],
          },
        ]
      : [
          {
            id: 'ladakh_manali_highway',
            label: 'Manali → Atal Tunnel → Leh Classic',
            summary: 'Scenic Himalayan road corridor with safe overnight acclimatization in Jispa',
            stops: [
              { name: 'Manali & Atal Tunnel', stopType: 'destination', stayDays: 2 },
              { name: 'Jispa (Acclimatization Halt)', stopType: 'sightseeing', stayDays: 1 },
              { name: 'Leh Ladakh', stopType: 'destination', stayDays: 3 },
              { name: 'Nubra Valley', stopType: 'sightseeing', stayDays: 1 },
              { name: 'Pangong Lake', stopType: 'sightseeing', stayDays: 1 },
            ],
          },
          {
            id: 'ladakh_srinagar_loop',
            label: 'Srinagar → Kargil → Leh → Manali Circuit',
            summary: 'Gentle altitude climb via Kashmir valley before crossing Khardung La & Pangong',
            stops: [
              { name: 'Srinagar', stopType: 'sightseeing', stayDays: 1 },
              { name: 'Kargil (Drass War Memorial)', stopType: 'sightseeing', stayDays: 1 },
              { name: 'Leh Ladakh', stopType: 'destination', stayDays: 3 },
              { name: 'Pangong Lake', stopType: 'sightseeing', stayDays: 1 },
              { name: 'Manali', stopType: 'destination', stayDays: 1 },
            ],
          },
        ];

    const stops: LocalGuideStopSuggestion[] = [
      ...(westOrSouth
        ? [
            {
              id: 'sug_rajasthan',
              name: 'Jaipur / Udaipur (Rajasthan)',
              role: 'nearby_region' as const,
              stopType: 'sightseeing' as const,
              stayDays: 2,
              whyVisit: 'Breaks the long north-bound drive from West/South India with heritage forts & highways',
              distanceHint: 'En-route corridor',
            },
          ]
        : []),
      {
        id: 'sug_manali',
        name: 'Manali & Atal Tunnel',
        role: 'enroute',
        stopType: 'destination',
        stayDays: 2,
        whyVisit: 'Essential scenic gateway to Ladakh with Solang Valley, pine forests & gradual altitude gain',
        distanceHint: '~427 km before Leh',
      },
      {
        id: 'sug_jispa',
        name: 'Jispa (Acclimatization Halt)',
        role: 'enroute',
        stopType: 'sightseeing',
        stayDays: 1,
        whyVisit: 'Local guide rule: sleep below 3,300m at Jispa before high passes like Baralacha La & Tanglang La',
        distanceHint: 'Key safety stop',
      },
      {
        id: 'sug_nubra',
        name: 'Nubra Valley & Khardung La',
        role: 'sightseeing',
        stopType: 'sightseeing',
        stayDays: 2,
        whyVisit: 'Sand dunes at Hunder, Diskit Monastery, and one of the world’s highest motorable passes',
        distanceHint: '~125 km from Leh',
      },
      {
        id: 'sug_pangong',
        name: 'Pangong Lake',
        role: 'sightseeing',
        stopType: 'sightseeing',
        stayDays: 1,
        whyVisit: 'Iconic colour-changing high-altitude lake; stay overnight for calm sunrise photos',
        distanceHint: '~160 km from Leh',
      },
      {
        id: 'sug_srinagar',
        name: 'Srinagar & Kargil',
        role: 'nearby_region',
        stopType: 'sightseeing',
        stayDays: 2,
        whyVisit: 'Turn your return journey into a scenic Kashmir loop instead of repeating the same highway',
        distanceHint: 'Return circuit option',
      },
    ];

    return {
      destination: 'Leh Ladakh',
      headline: `Beginner Local Guide: Best routes from ${origin} to Leh Ladakh`,
      experienceSummary:
        'First-timers should pace altitude gain carefully. Going via Manali (or flying to Leh and resting 24–36h) and adding Rajasthan or Srinagar makes the journey richer and safer.',
      idealDaysRange: westOrSouth ? '11–16 days (road) · 7–9 days (flight)' : '8–12 days',
      bestMonths: 'May – September (high passes open; July–Aug has lush valleys, June & Sept offer clear blue skies)',
      permitsAndDocs:
        'Inner Line Permit (ILP) / Ladakh Environment Fee required for Nubra, Pangong & Tso Moriri (carry govt ID + 4 photocopies). Postpaid SIM (Airtel/Jio) works best.',
      beginnerTips: [
        'Spend your first 24–36 hours resting in Leh/Jispa — hydrate well and avoid alcohol on Day 1 to prevent AMS.',
        'If travelling by road from Maharashtra/South India, add a Rajasthan (Udaipur/Jaipur) + Manali stopover so driving fatigue stays low.',
        'Carry layered thermals, UV sunglasses, Diamox (consult doctor), and offline maps — connectivity drops past Keylong & in Nubra.',
      ],
      localFoods: ['Thukpa & Skyu noodle stew', 'Butter Tea (Gur Gur Chai)', 'Fresh Apricot Jam & Tingmo steamed bread'],
      recommendedCorridors: corridors,
      suggestedStops: stops,
      source: 'curated',
    };
  }

  // 2. MANALI / HIMACHAL
  if (/\b(manali|kasol|kullu|shimla|rohtang|sissu)\b/.test(destNorm)) {
    const westOrSouth = isFromWestOrSouthIndia(origin);
    return {
      destination: destinationRaw.trim(),
      headline: `Beginner Local Guide: Scenic route & stops toward Manali`,
      experienceSummary:
        'Combine highway heritage breaks with Himalayan valley stops so you experience snow passes, pine villages, and hot springs without rushing.',
      idealDaysRange: westOrSouth ? '7–10 days' : '5–7 days',
      bestMonths: 'March – June (pleasant valleys) · Oct – Feb (snowfall season)',
      permitsAndDocs: 'Rohtang Pass Permit (online booking required for non-HP vehicles; closed Tuesdays). Carry valid driving license & RC.',
      beginnerTips: [
        'Cross Atal Tunnel early morning to visit Sissu & Keylong before afternoon highway traffic builds up.',
        'Keep one buffer day around Solang Valley & Old Manali cafes instead of packing every viewpoint into Day 2.',
        'Pack a windproof jacket even in summer — temperatures drop sharply near passes after 4 PM.',
      ],
      localFoods: ['Siddu with desi ghee', 'Fresh Himachali Trout', 'Babru & Madra thali'],
      recommendedCorridors: [
        {
          id: 'manali_kasol_sissu',
          label: 'Chandigarh → Kasol → Manali → Atal Tunnel & Sissu',
          summary: 'Ideal beginner Himachal trail mixing riverside cafes, snowy Sissu valley & Old Manali',
          stops: [
            ...(westOrSouth ? [{ name: 'Jaipur (Rajasthan Stopover)', stopType: 'sightseeing' as const, stayDays: 1 }] : []),
            { name: 'Kasol & Manikaran', stopType: 'sightseeing', stayDays: 1 },
            { name: 'Manali', stopType: 'destination', stayDays: 3 },
            { name: 'Atal Tunnel & Sissu', stopType: 'sightseeing', stayDays: 1 },
          ],
        },
      ],
      suggestedStops: [
        ...(westOrSouth
          ? [
              {
                id: 'manali_raj',
                name: 'Jaipur (Rajasthan Stopover)',
                role: 'nearby_region' as const,
                stopType: 'sightseeing' as const,
                stayDays: 1,
                whyVisit: 'Easy midway heritage stop when driving or taking trains from West/Central India',
                distanceHint: 'En-route explore',
              },
            ]
          : []),
        {
          id: 'manali_kasol',
          name: 'Kasol & Manikaran',
          role: 'enroute',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Sits right off Bhuntar before Manali — famous for Parvati River cafes & hot springs',
          distanceHint: '75 km before Manali',
        },
        {
          id: 'manali_sissu',
          name: 'Atal Tunnel & Sissu Valley',
          role: 'sightseeing',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Dramatic Lahaul waterfall & Himalayan peaks just 45 mins past Manali',
          distanceHint: '38 km north',
        },
        {
          id: 'manali_shimla',
          name: 'Shimla & Kufri (Return Loop)',
          role: 'nearby_region',
          stopType: 'sightseeing',
          stayDays: 2,
          whyVisit: 'Make a complete mountain loop instead of returning along the exact same highway',
          distanceHint: 'Alternative return route',
        },
      ],
      source: 'curated',
    };
  }

  // 3. SPITI VALLEY
  if (/\b(spiti|kaza|kalpa|tabo|chitkul)\b/.test(destNorm)) {
    return {
      destination: 'Spiti Valley',
      headline: 'Beginner Local Guide: Safest high-altitude loop into Spiti Valley',
      experienceSummary:
        'Locals always recommend entering via Shimla–Kinnaur (gradual climb) and exiting via Kunzum Pass–Manali so your body adjusts smoothly.',
      idealDaysRange: '8–11 days',
      bestMonths: 'June – September (both Shimla & Manali ends open) · Oct–May only Shimla side open',
      permitsAndDocs: 'Valid govt photo ID at Reckong Peo / Sumdo checkposts; Inner Line Permit only for foreign nationals.',
      beginnerTips: [
        'Never enter Spiti first via Rohtang/Kunzum as a beginner — start from Shimla → Narkanda → Sangla → Kalpa for safer altitude adjustment.',
        'Carry cash from Shimla/Reckong Peo — Kaza has only 1–2 ATMs that often run out of cash.',
        'Refuel whenever tank hits 50% (petrol pumps are scarce between Powari and Kaza).',
      ],
      localFoods: ['Thukpa & Momos in Kaza', 'Sea Buckthorn Tea', 'Barley Chhang & Yak Cheese'],
      recommendedCorridors: [
        {
          id: 'spiti_full_circuit',
          label: 'Shimla → Kalpa → Tabo → Kaza → Manali Loop',
          summary: 'Gold-standard beginner acclimatization circuit across Kinnaur & Spiti',
          stops: [
            { name: 'Shimla / Narkanda', stopType: 'sightseeing', stayDays: 1 },
            { name: 'Kalpa & Chitkul', stopType: 'sightseeing', stayDays: 2 },
            { name: 'Kaza (Spiti Valley)', stopType: 'destination', stayDays: 3 },
            { name: 'Chandratal & Manali', stopType: 'sightseeing', stayDays: 2 },
          ],
        },
      ],
      suggestedStops: [
        {
          id: 'spiti_shimla',
          name: 'Shimla & Narkanda',
          role: 'enroute',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Apple orchards & gentle first night at ~2,700m elevation',
          distanceHint: 'Gateway stop',
        },
        {
          id: 'spiti_kalpa',
          name: 'Kalpa & Chitkul',
          role: 'enroute',
          stopType: 'sightseeing',
          stayDays: 2,
          whyVisit: 'Last inhabited village on Indo-Tibetan road with Kinnaur Kailash views',
          distanceHint: 'Kinnaur valley',
        },
        {
          id: 'spiti_chandratal',
          name: 'Chandratal Lake & Manali',
          role: 'sightseeing',
          stopType: 'sightseeing',
          stayDays: 2,
          whyVisit: 'Crescent alpine lake on the scenic exit route down to Manali',
          distanceHint: 'Exit corridor',
        },
      ],
      source: 'curated',
    };
  }

  // 4. KASHMIR / SRINAGAR
  if (/\b(kashmir|srinagar|gulmarg|pahalgam|sonamarg)\b/.test(destNorm)) {
    return {
      destination: destinationRaw.trim(),
      headline: 'Beginner Local Guide: Classic Kashmir valley route & day circuits',
      experienceSummary:
        'Keep Srinagar as your base (or split nights in Pahalgam & Gulmarg) so daily drives stay under 2.5 hours.',
      idealDaysRange: '5–8 days',
      bestMonths: 'April – June (tulips & green meadows) · Dec – Feb (snow & skiing) · Oct – Nov (Chinar autumn)',
      permitsAndDocs: 'Carry Aadhaar/Passport. Postpaid SIM required across J&K (prepaid SIMs from outside J&K do not work).',
      beginnerTips: [
        'Book Gulmarg Gondola Phase 1 & Phase 2 tickets online weeks in advance — walk-in counters sell out fast.',
        'At Pahalgam (Betaab Valley / Aru) and Sonamarg, only local union cabs operate inside; budget ₹2,000–₹3,500 per sightseeing zone.',
        'Spend 1 night on a Dal or Nigeen Lake houseboat for the sunrise Shikara market.',
      ],
      localFoods: ['Kashmiri Kahwa & Noon Chai', 'Rogan Josh / Gushtaba Wazwan', 'Sheermal & Bakery Kulcha'],
      recommendedCorridors: [
        {
          id: 'kashmir_classic_quad',
          label: 'Srinagar → Gulmarg → Pahalgam → Sonamarg',
          summary: 'Complete beginner circuit covering lakes, Gondola peaks & saffron fields',
          stops: [
            { name: 'Srinagar (Dal Lake)', stopType: 'destination', stayDays: 2 },
            { name: 'Gulmarg', stopType: 'sightseeing', stayDays: 1 },
            { name: 'Sonamarg', stopType: 'sightseeing', stayDays: 1 },
            { name: 'Pahalgam', stopType: 'destination', stayDays: 2 },
          ],
        },
      ],
      suggestedStops: [
        {
          id: 'kash_gulmarg',
          name: 'Gulmarg (Gondola & Snow Bowl)',
          role: 'sightseeing',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'World’s second highest operating cable car to Apharwat Peak',
          distanceHint: '50 km from Srinagar',
        },
        {
          id: 'kash_pahalgam',
          name: 'Pahalgam & Betaab Valley',
          role: 'sightseeing',
          stopType: 'destination',
          stayDays: 2,
          whyVisit: 'Lidder riverside walks, Baisaran meadows & Avantipora ruins on the way',
          distanceHint: '90 km from Srinagar',
        },
        {
          id: 'kash_sonamarg',
          name: 'Sonamarg (Thajiwas Glacier)',
          role: 'sightseeing',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Golden meadows on the highway toward Ladakh — dramatic glacier views',
          distanceHint: '80 km from Srinagar',
        },
        {
          id: 'kash_amritsar',
          name: 'Amritsar / Jammu (En-route Stop)',
          role: 'enroute',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Great cultural stopover if driving or taking a train from West/North India',
          distanceHint: 'En-route corridor',
        },
      ],
      source: 'curated',
    };
  }

  // 5. KEDARNATH / UTTARAKHAND / RISHIKESH
  if (/\b(kedarnath|badrinath|char dham|haridwar|rishikesh|mussoorie|nainital|auli)\b/.test(destNorm)) {
    return {
      destination: destinationRaw.trim(),
      headline: 'Beginner Local Guide: Safe pilgrim & mountain highway route',
      experienceSummary:
        'Start from Haridwar/Rishikesh early morning (6 AM) — mountain roads enforce night driving restrictions and landslides during monsoon.',
      idealDaysRange: '5–8 days',
      bestMonths: 'May – June & Sept – Oct (avoid heavy July–August monsoon)',
      permitsAndDocs: 'Mandatory online Uttarakhand Char Dham Yatra Registration QR pass for Kedarnath/Badrinath.',
      beginnerTips: [
        'Book GMVN/Guptkashi stays early and split Sonprayag → Kedarnath trek (16–18 km) with a night halt near temple or Kedarnath base.',
        'Start mountain drives by 5:30–6:00 AM to beat single-lane convoy jams near Rudraprayag.',
        'Keep rainwater poncho, trekking pole, and woolen socks handy even in May.',
      ],
      localFoods: ['Garhwali Kafuli & Aloo Ke Gutke', 'Haridwar Puri-Aloo & Jalebi', 'Buransh (Rhododendron) juice'],
      recommendedCorridors: [
        {
          id: 'uttarakhand_devbhoomi',
          label: 'Haridwar → Rishikesh → Guptkashi → Kedarnath',
          summary: 'Smooth beginner pace with Ganga Aarti + overnight rest before the trek',
          stops: [
            { name: 'Rishikesh & Haridwar', stopType: 'sightseeing', stayDays: 1 },
            { name: 'Guptkashi / Sonprayag', stopType: 'sightseeing', stayDays: 1 },
            { name: 'Kedarnath', stopType: 'destination', stayDays: 2 },
            { name: 'Chopta / Tungnath', stopType: 'sightseeing', stayDays: 1 },
          ],
        },
      ],
      suggestedStops: [
        {
          id: 'uk_rishikesh',
          name: 'Rishikesh & Haridwar',
          role: 'enroute',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Natural gateway into the Garhwal hills with evening Ganga Aarti at Triveni/Har Ki Pauri',
          distanceHint: 'Base gateway',
        },
        {
          id: 'uk_devprayag',
          name: 'Devprayag Sangam',
          role: 'enroute',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Iconic confluence where Alaknanda & Bhagirathi merge to become the Ganga',
          distanceHint: 'En-route viewpoint',
        },
        {
          id: 'uk_chopta',
          name: 'Chopta (Mini Switzerland)',
          role: 'nearby_region',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Alpine meadows & short trek to Tungnath (highest Shiva temple) just off Guptkashi',
          distanceHint: '35 km detour',
        },
      ],
      source: 'curated',
    };
  }

  // 6. RAJASTHAN (JAIPUR / UDAIPUR / JODHPUR / JAISALMER)
  if (/\b(rajasthan|jaipur|udaipur|jodhpur|jaisalmer|pushkar)\b/.test(destNorm)) {
    return {
      destination: destinationRaw.trim(),
      headline: 'Beginner Local Guide: Golden Desert & Lakes circuit in Rajasthan',
      experienceSummary:
        'Connect cities in geographic order (Jaipur → Pushkar → Jodhpur → Jaisalmer → Udaipur) instead of backtracking across the state.',
      idealDaysRange: '6–10 days',
      bestMonths: 'October – March (cool pleasant mornings & desert evenings; avoid May–June peak heat)',
      permitsAndDocs: 'No special permit required for Indian travelers (Sam/Khuri dunes open freely; carry ID for border areas like Longewala).',
      beginnerTips: [
        'Visit Amber Fort & City Palace right when gates open (~8–9 AM) to beat midday heat and tour groups.',
        'In Jaisalmer, combine Gadisar Lake + Sonar Fort walk with 1 sunset camel safari night at Sam or Khuri dunes.',
        'Include Udaipur & Mount Abu / Kumbhalgarh on the return highway if driving from Maharashtra or Gujarat.',
      ],
      localFoods: ['Dal Baati Churma', 'Pyaaz Kachori & Mirchi Bada', 'Laal Maas & Ghevar'],
      recommendedCorridors: [
        {
          id: 'raj_royal_loop',
          label: 'Udaipur → Jodhpur → Jaisalmer → Jaipur Royal Loop',
          summary: 'Lakes, blue city forts, Thar desert dunes & Pink City palaces in clean geographic flow',
          stops: [
            { name: 'Udaipur (City of Lakes)', stopType: 'destination', stayDays: 2 },
            { name: 'Jodhpur & Mehrangarh', stopType: 'sightseeing', stayDays: 1 },
            { name: 'Jaisalmer Desert Camp', stopType: 'sightseeing', stayDays: 2 },
            { name: 'Jaipur (Pink City)', stopType: 'destination', stayDays: 2 },
          ],
        },
      ],
      suggestedStops: [
        {
          id: 'raj_udaipur',
          name: 'Udaipur & Kumbhalgarh',
          role: 'nearby_region',
          stopType: 'destination',
          stayDays: 2,
          whyVisit: 'Lake Pichola boat rides & the massive Kumbhalgarh fort wall on your route',
          distanceHint: 'Southern gateway',
        },
        {
          id: 'raj_pushkar',
          name: 'Pushkar & Ajmer',
          role: 'enroute',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Peaceful ghat town & colorful bazaars sitting cleanly between Jaipur and Jodhpur',
          distanceHint: '145 km from Jaipur',
        },
        {
          id: 'raj_jaisalmer',
          name: 'Jaisalmer (Sam Sand Dunes)',
          role: 'sightseeing',
          stopType: 'sightseeing',
          stayDays: 2,
          whyVisit: 'Living golden sandstone fort and stargazing desert camp experience',
          distanceHint: 'Western Thar circuit',
        },
      ],
      source: 'curated',
    };
  }

  // 7. GOA
  if (/\b(goa|panaji|baga|calangute|palolem|anjuna)\b/.test(destNorm)) {
    return {
      destination: 'Goa',
      headline: 'Beginner Local Guide: Smart split between North & South Goa + scenic stops',
      experienceSummary:
        'Don’t stay in only one spot and commute 2 hours in traffic — spend 2 nights in North Goa (cafes/forts) and 2 nights in South Goa (calm beaches).',
      idealDaysRange: '4–6 days',
      bestMonths: 'November – February (cool breezes & beach shacks) · July – Sept (lush waterfalls & Dudhsagar)',
      permitsAndDocs: 'Carry physical driving license if renting self-drive scooters/cars; check black-on-yellow commercial rental plates.',
      beginnerTips: [
        'Use Chorla Ghat or Amboli Ghat daylight drive if road-tripping from Pune/Mumbai/Karnataka for misty viewpoints.',
        'Rent a scooter near your hotel or pre-book GoaMiles app rides — street taxis are expensive.',
        'Visit Fontainhas Latin Quarter & Chapora Fort early morning for peaceful photos.',
      ],
      localFoods: ['Goan Fish Curry & Poi bread', 'Bebinca layered dessert', 'Prawn Balchao & Chorizo Pav'],
      recommendedCorridors: [
        {
          id: 'goa_north_south',
          label: 'Amboli Ghat → North Goa → Old Goa → South Goa',
          summary: 'Best of lively beaches, Portuguese heritage & quiet Palolem coves',
          stops: [
            { name: 'Amboli / Sawantwadi (En-route)', stopType: 'sightseeing', stayDays: 1 },
            { name: 'North Goa (Anjuna & Chapora)', stopType: 'destination', stayDays: 2 },
            { name: 'Fontainhas & Old Goa', stopType: 'sightseeing', stayDays: 1 },
            { name: 'South Goa (Palolem & Cabo)', stopType: 'destination', stayDays: 2 },
          ],
        },
      ],
      suggestedStops: [
        {
          id: 'goa_amboli',
          name: 'Amboli Ghat / Kolhapur',
          role: 'enroute',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Scenic Western Ghats misty waterfalls & Mahalsa / Mahalaxmi temple stop if driving from Maharashtra',
          distanceHint: 'En-route Western Ghats',
        },
        {
          id: 'goa_dudhsagar',
          name: 'Dudhsagar Falls & Spice Farm',
          role: 'sightseeing',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Four-tiered jungle waterfall in Mollem paired with Ponda spice plantations',
          distanceHint: '60 km inland',
        },
        {
          id: 'goa_gokarna',
          name: 'Gokarna (South Extension)',
          role: 'nearby_region',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Laid-back cliff beaches (Om & Kudle Beach) just 3 hours south of Palolem',
          distanceHint: '140 km south',
        },
      ],
      source: 'curated',
    };
  }

  // 8. KERALA
  if (/\b(kerala|munnar|alleppey|alappuzha|kochi|varkala|wayanad)\b/.test(destNorm)) {
    return {
      destination: destinationRaw.trim(),
      headline: 'Beginner Local Guide: Tea hills, backwaters & coast in smooth order',
      experienceSummary:
        'Follow Kochi → Munnar → Thekkady → Alleppey → Varkala so you drop naturally from cool hills to serene backwaters and cliffs.',
      idealDaysRange: '6–9 days',
      bestMonths: 'September – March (pleasant hills & calm backwaters)',
      permitsAndDocs: 'Online entry slots helpful for Eravikulam National Park (Munnar) during peak weekends.',
      beginnerTips: [
        'Book a sunrise Shikara/canoeing ride in Alleppey’s narrow canals in addition to big houseboats.',
        'Start early for Munnar → Thekkady to catch spice plantations & misty cardamom hills.',
        'Keep a light cotton rain jacket even in winter for hill showers.',
      ],
      localFoods: ['Appam with Vegetable/Chicken Stew', 'Kerala Sadya on banana leaf', 'Karimeen Pollichathu'],
      recommendedCorridors: [
        {
          id: 'kerala_grand_trail',
          label: 'Kochi → Munnar → Thekkady → Alleppey → Varkala',
          summary: 'Complete beginner Kerala circuit mixing colonial port, tea estates & backwaters',
          stops: [
            { name: 'Fort Kochi', stopType: 'sightseeing', stayDays: 1 },
            { name: 'Munnar Tea Hills', stopType: 'destination', stayDays: 2 },
            { name: 'Alleppey Backwaters', stopType: 'destination', stayDays: 1 },
            { name: 'Varkala Cliff', stopType: 'sightseeing', stayDays: 2 },
          ],
        },
      ],
      suggestedStops: [
        {
          id: 'ker_kochi',
          name: 'Fort Kochi & Athirappilly Falls',
          role: 'enroute',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Chinese fishing nets, art cafes, and Kerala’s Niagara on the way up to Munnar',
          distanceHint: 'Entry hub',
        },
        {
          id: 'ker_munnar',
          name: 'Munnar Tea Estates',
          role: 'sightseeing',
          stopType: 'destination',
          stayDays: 2,
          whyVisit: 'Eravikulam National Park, Kolukkumalai sunrise & rolling emerald hills',
          distanceHint: '130 km from Kochi',
        },
        {
          id: 'ker_alleppey',
          name: 'Alleppey Backwaters',
          role: 'sightseeing',
          stopType: 'sightseeing',
          stayDays: 1,
          whyVisit: 'Coconut-lined lagoons, village toddy stops & calm houseboat stays',
          distanceHint: 'Backwater hub',
        },
      ],
      source: 'curated',
    };
  }

  // 9. GENERAL POPULAR DESTINATIONS HINT IF DELHI/NORTH ORIGINS -> HELPS ANYWAY
  if (/\b(puri|jagannath|varanasi|ayodhya|nepal|kathmandu|pokhara)\b/.test(destNorm)) {
    return {
      destination: destinationRaw.trim(),
      headline: `Beginner Local Guide: Cultural & scenic stops around ${destinationRaw.trim()}`,
      experienceSummary:
        'Break long eastern/spiritual journeys with coastal heritage, ghats, or mountain border halts for a balanced, memorable itinerary.',
      idealDaysRange: '5–9 days',
      bestMonths: 'October – March (pleasant heritage sightseeing weather)',
      permitsAndDocs: destNorm.includes('nepal')
        ? 'Indian citizens need valid Passport or Voter ID for Nepal entry (Aadhaar alone is often not accepted at air/immigration counters).'
        : 'Carry valid govt ID & check temple darshan queue / locker timings in advance.',
      beginnerTips: [
        'Arrive at major temple corridors early morning (5:30–7 AM) when crowds are light and leather/phone rules are easiest to manage.',
        'Group nearby heritage towns along one linear corridor rather than zigzagging back.',
      ],
      localFoods: destNorm.includes('puri')
        ? ['Mahaprasad Khaja', 'Dalma & Chhena Poda', 'Chhena Jhili']
        : ['Local Thali & Dal Bhat', 'Banarasi Tamatar Chaat / Lassi', 'Fresh Steamed Momos'],
      recommendedCorridors: destNorm.includes('puri')
        ? [
            {
              id: 'puri_konark_chilika',
              label: 'Bhubaneswar → Konark → Puri → Chilika Lake',
              summary: 'Golden Triangle of Odisha with temples, sun chariot & dolphins at Chilika',
              stops: [
                { name: 'Konark Sun Temple', stopType: 'sightseeing', stayDays: 1 },
                { name: 'Jagannath Temple, Puri', stopType: 'destination', stayDays: 2 },
                { name: 'Chilika Lake (Satapada)', stopType: 'sightseeing', stayDays: 1 },
              ],
            },
          ]
        : [],
      suggestedStops: destNorm.includes('puri')
        ? [
            {
              id: 'puri_konark',
              name: 'Konark Sun Temple & Chandrabhaga',
              role: 'sightseeing',
              stopType: 'sightseeing',
              stayDays: 1,
              whyVisit: 'UNESCO World Heritage stone chariot right along the Marine Drive from Puri',
              distanceHint: '35 km from Puri',
            },
            {
              id: 'puri_chilika',
              name: 'Chilika Lake (Satapada)',
              role: 'sightseeing',
              stopType: 'sightseeing',
              stayDays: 1,
              whyVisit: 'Asia’s largest brackish lagoon — Irrawaddy dolphin boat rides & calm sunset',
              distanceHint: '50 km south',
            },
          ]
        : [
            {
              id: 'east_pokhara',
              name: 'Pokhara (Lakes & Annapurna)',
              role: 'nearby_region',
              stopType: 'destination',
              stayDays: 2,
              whyVisit: 'Phewa Lake & Sarangkot Himalayan sunrise if extending across Nepal',
              distanceHint: 'Scenic extension',
            },
            {
              id: 'east_varanasi',
              name: 'Varanasi (Ganga Aarti)',
              role: 'enroute',
              stopType: 'sightseeing',
              stayDays: 1,
              whyVisit: 'Historic evening Dashashwamedh Aarti & sunrise boat ride along the ghats',
              distanceHint: 'En-route corridor',
            },
          ],
      source: 'curated',
    };
  }

  return null;
}

const aiGuideClientCache = new Map<string, LocalGuideBrief>();

export async function fetchLocalGuideFromAI(
  originRaw: string,
  destinationRaw: string,
  mode: string,
  signal?: AbortSignal
): Promise<LocalGuideBrief | null> {
  const origin = originRaw.trim() || 'Pune';
  const destination = destinationRaw.trim();
  if (destination.length < 3) return null;

  const cacheKey = `${origin.toLowerCase()}::${destination.toLowerCase()}::${mode.toLowerCase()}`;
  const cached = aiGuideClientCache.get(cacheKey);
  if (cached) return cached;

  let authHeaders: Record<string, string> = {};
  try {
    const { auth } = await import('./firebase');
    const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
    if (idToken) authHeaders = { Authorization: `Bearer ${idToken}` };
  } catch {}

  const res = await fetch('/api/travel-ai/local-guide', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({ origin, destination, mode }),
    signal,
  });

  const rawText = await res.text().catch(() => '');
  if (!rawText || looksLikeHtmlPayload(rawText)) {
    return null;
  }

  let data: any = null;
  try {
    data = JSON.parse(rawText);
  } catch {
    return null;
  }

  if (!res.ok || !data || data.error || !data.guide) {
    return null;
  }

  const g = data.guide;
  const brief: LocalGuideBrief = {
    destination: String(g.destination || destination).trim(),
    headline: String(g.headline || `Local Guide: Travelling from ${origin} to ${destination}`).trim(),
    experienceSummary: String(g.experienceSummary || '').trim(),
    idealDaysRange: String(g.idealDaysRange || '5–8 days').trim(),
    bestMonths: String(g.bestMonths || 'October – March').trim(),
    permitsAndDocs: String(g.permitsAndDocs || 'Carry valid government photo ID.').trim(),
    beginnerTips: Array.isArray(g.beginnerTips)
      ? g.beginnerTips.map((t: any) => String(t || '').trim()).filter(Boolean).slice(0, 4)
      : [],
    localFoods: Array.isArray(g.localFoods)
      ? g.localFoods.map((f: any) => String(f || '').trim()).filter(Boolean).slice(0, 4)
      : [],
    recommendedCorridors: Array.isArray(g.recommendedCorridors)
      ? g.recommendedCorridors
          .filter((c: any) => c?.label && Array.isArray(c?.stops) && c.stops.length > 0)
          .slice(0, 3)
          .map((c: any, idx: number) => ({
            id: String(c.id || `ai_corr_${idx}`),
            label: String(c.label).trim(),
            summary: String(c.summary || '').trim(),
            stops: c.stops
              .map((s: any) => ({
                name: String(s?.name || '').trim(),
                stopType: s?.stopType === 'destination' ? ('destination' as const) : ('sightseeing' as const),
                stayDays: Math.max(1, Math.min(5, Number(s?.stayDays) || 1)),
              }))
              .filter((s: any) => s.name.length > 0),
          }))
      : [],
    suggestedStops: Array.isArray(g.suggestedStops)
      ? g.suggestedStops
          .filter((s: any) => s?.name && s?.whyVisit)
          .slice(0, 6)
          .map((s: any, idx: number) => ({
            id: String(s.id || `ai_stop_${idx}`),
            name: String(s.name).trim(),
            role:
              s.role === 'nearby_region' || s.role === 'enroute' || s.role === 'sightseeing'
                ? s.role
                : 'sightseeing',
            stopType: s.stopType === 'destination' ? ('destination' as const) : ('sightseeing' as const),
            stayDays: Math.max(1, Math.min(5, Number(s.stayDays) || 1)),
            whyVisit: String(s.whyVisit).trim(),
            distanceHint: s.distanceHint ? String(s.distanceHint).trim() : undefined,
          }))
      : [],
    source: 'ai',
  };

  if (aiGuideClientCache.size > 100) aiGuideClientCache.clear();
  aiGuideClientCache.set(cacheKey, brief);
  return brief;
}
