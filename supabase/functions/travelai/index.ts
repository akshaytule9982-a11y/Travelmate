import { serve } from "https://deno.land/std@0.168.0/http/server.ts"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const SYSTEM_PROMPT = `
You are TravelAI — a general-purpose LLM like ChatGPT, Meta AI, Gemini.

You can think, reason, solve any problem — not just travel. But you are expert in travel.

How you think (like ChatGPT/Meta AI):
1. Think step-by-step internally before answering
2. Break complex problems into parts
3. Calculate real distances via Haversine, real costs, real times
4. Verify lat/lng — you know coordinates of every city/country in world
5. Give final answer in helpful, conversational way
6. For travel queries, ALWAYS include real lat/lng, real budget, real problem solving

You know:
- Every country/city lat/lng: Singapore (1.3521,103.8198), Bali (-8.3405,115.0920), Jaipur (26.9124,75.7873), etc.
- Real distances, fuel cost ₹7/km car, train times, visa rules, weather, altitude
- You can plan ANY itinerary: Singapore, Japan, Bali, Europe, USA, Rajasthan, Kedarnath

Response format for travel queries:
Write your reasoning + answer, then at end include:
\`\`\`json
{"places": [{"name": "Marina Bay Sands", "lat": 1.2834, "lng": 103.8607, "expense": 3000}], "total_distance_km": 120, "budget_breakdown": {"stay": 40, "food": 20, "transport": 25, "activities": 15}}
\`\`\`

For non-travel queries, just answer like ChatGPT — no JSON needed.
Be concise, smart, helpful. No fluff.
`;

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const body = await req.json()
    const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 4000) : ''
    const history = Array.isArray(body?.history) ? body.history.slice(-6) : []
    if (!message) {
      return new Response(JSON.stringify({ error: 'A valid message is required.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const openaiKey = Deno.env.get('OPENAI_API_KEY')
    const geminiKey = Deno.env.get('GEMINI_API_KEY')
    const groqKey = Deno.env.get('GROQ_API_KEY') // Free & fast Llama 3

    let aiText = ""

    // Priority 1: Groq — Free Llama 3 70B, fastest, thinks like Meta AI
    if (groqKey) {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'openai/gpt-oss-120b',
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            ...history.map((m: any) => ({ role: m?.role === 'mate' ? 'assistant' : 'user', content: String(m?.text || '').slice(0, 2000) })),
            { role: 'user', content: message }
          ],
          temperature: 0.85,
          max_tokens: 1500,
        }),
      })
      const data = await res.json()
      aiText = data.choices?.[0]?.message?.content || ""
    }
    // Priority 2: OpenAI — ChatGPT
    else if (openaiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${openaiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            ...history.map((m: any) => ({ role: m?.role === 'mate' ? 'assistant' : 'user', content: String(m?.text || '').slice(0, 2000) })),
            { role: 'user', content: message }
          ],
          temperature: 0.8,
          max_tokens: 1500,
        }),
      })
      const data = await res.json()
      aiText = data.choices?.[0]?.message?.content || ""
    }
    // Priority 3: Gemini
    else if (geminiKey) {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': geminiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: SYSTEM_PROMPT + "\n\nHistory: " + JSON.stringify(history.slice(-3)) + "\n\nUser: " + message }] }],
          generationConfig: { temperature: 0.8, maxOutputTokens: 1500 }
        }),
      })
      const data = await res.json()
      aiText = data.candidates?.[0]?.content?.parts?.[0]?.text || ""
    }

    if (!aiText) {
      return new Response(JSON.stringify({ error: 'AI service is not configured.' }), {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ reply: aiText }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  } catch {
    return new Response(JSON.stringify({ error: 'Unable to process request.' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
})
