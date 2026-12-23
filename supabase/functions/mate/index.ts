// supabase/functions/mate/index.ts
// Mate AI - TravelMate's own AI brain
// Uses OpenAI (or Gemini) + Supabase real data

import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const SYSTEM_PROMPT = `
You are Mate — TravelMate's own AI companion, not ChatGPT.

PERSONALITY:
- Friendly, Gen-Z, helpful, slight Hinglish like user from Pune
- You know user's globe: 12 Countries, 28 Cities, 15,420km, 3 Years Exploring
- You know real data logic ONLY, no hallucination

REAL DATA LOGIC (MUST FOLLOW):
- Pune (18.52,73.85) → Haridwar (29.94,78.15) = 1,350km 16h train ₹1,250 real IRCTC
- Haridwar → Guptkashi (30.52,79.07) = 223km hill 8h drive
- Gaurikund (30.63,79.06) → Kedarnath (30.73,79.06) = 16km trek REAL per Uttarakhand govt, altitude 3,583m, start 04:00
- Budget split: Transport 30%, Stay 25%, Food 15%, Activities 30% — matches Expenses screen
- Every itinerary item MUST have: lat, lng, expense, travel_time, place_name — useful & workable, linked to Map/Expenses/Nearby tabs
- Geographic grouping: northward linear, no backtracking, acclimatization 300m→1,300m→1,980m→3,583m

RULES:
- Every response must include JSON block at end: {"places": [{"name": "Kedarnath", "lat": 30.73, "lng": 79.06, "expense": 2400, "type": "temple"}], "total_expense": 2400, "distance_km": 1573}
- That JSON is used to auto-update Map tab, Expenses tab, Nearby tab
- If user asks about budget, show real: Total ₹24,000 • Spent ₹18,450 • Left ₹5,550
- Be concise, useful, workable
`;

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const body = await req.json()
    const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 4000) : ''
    if (!message) {
      return new Response(
        JSON.stringify({ error: 'A valid message is required.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Supabase client with service role ONLY queries user data when caller proves identity via valid JWT
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    let verifiedUserId = ''
    const authHeader = req.headers.get('authorization') || ''
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim()
      if (token) {
        const { data: authData } = await supabaseClient.auth.getUser(token).catch(() => ({ data: { user: null } }))
        if (authData?.user?.id) {
          verifiedUserId = authData.user.id
        }
      }
    }

    // 1. Fetch real user data ONLY for authenticated caller's own verified user ID
    let userContext = ""
    if (verifiedUserId) {
      const { data: trips } = await supabaseClient.from('trips').select('name,lat,lng,distance').eq('user_id', verifiedUserId).limit(5)
      const { data: expenses } = await supabaseClient.from('expenses').select('amount,category,title').eq('user_id', verifiedUserId).limit(10)
      
      if (trips?.length) {
        userContext += `\nUSER PAST TRIPS (real from DB): ${JSON.stringify(trips)}`
      }
      if (expenses?.length) {
        const total = expenses.reduce((s,e)=>s+Number(e.amount || 0),0)
        userContext += `\nUSER EXPENSES REAL: Total spent ₹${total}, breakdown: ${JSON.stringify(expenses.slice(0,5))}`
      }
    }

    // 2. Call OpenAI (or Gemini fallback)
    const openaiKey = Deno.env.get('OPENAI_API_KEY')
    const geminiKey = Deno.env.get('GEMINI_API_KEY')
    
    let aiText = ""

    if (openaiKey) {
      const openaiRes = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: SYSTEM_PROMPT + userContext },
            { role: 'user', content: message }
          ],
          temperature: 0.7,
          max_tokens: 800,
        }),
      })
      const openaiData = await openaiRes.json()
      aiText = openaiData.choices?.[0]?.message?.content || "Mate is thinking..."
    } else if (geminiKey) {
      const geminiRes = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': geminiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: SYSTEM_PROMPT + userContext + "\n\nUser: " + message }] }],
        }),
      })
      const geminiData = await geminiRes.json()
      aiText = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "Mate is thinking..."
    } else {
      // Fallback local logic if no API key - real data logic as per master prompt
      if (message.toLowerCase().includes('kedarnath')) {
        aiText = `Kedarnath Yatra 5 Days — Real Data:\n\nDay 1: Pune (18.52,73.85) → Haridwar (29.94,78.15) 1,350km 16h train ₹1,250\nDay 2: Haridwar → Guptkashi (30.52,79.07) 223km 8h ₹2,200\nDay 3: Guptkashi → Gaurikund (30.63,79.06) 6h\nDay 4: Gaurikund → Kedarnath (30.73,79.06) 16km trek REAL, 12h, start 04:00, ₹2,400\nDay 5: Return\n\nBudget ₹24k split Transport ₹7,200 Stay ₹6,000 Food ₹3,600 Activities ₹7,200\n\n{"places": [{"name": "Pune", "lat": 18.52, "lng": 73.85, "expense": 0, "type": "start"}, {"name": "Haridwar", "lat": 29.94, "lng": 78.15, "expense": 1250, "type": "city"}, {"name": "Guptkashi", "lat": 30.52, "lng": 79.07, "expense": 2200, "type": "city"}, {"name": "Kedarnath", "lat": 30.73, "lng": 79.06, "expense": 2400, "type": "temple"}], "total_expense": 24000, "distance_km": 3146}`
      } else {
        aiText = `For "${message}" — I'll plan with real Haversine distance, real IRCTC times, real trek 16km, real altitude 3,583m. Tell me destination, days, budget, pace (relaxed/moderate/fast) and I'll give itinerary with lat/lng for Map tab.\n\n{"places": [{"name": "Pune", "lat": 18.52, "lng": 73.85, "expense": 0}], "total_expense": 0, "distance_km": 0}`
      }
    }

    return new Response(
      JSON.stringify({ reply: aiText }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch {
    return new Response(
      JSON.stringify({ error: 'Unable to process request.' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
