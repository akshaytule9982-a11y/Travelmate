// hooks/useTravelAI.ts
import { auth } from '../lib/firebase'
export type TripMetaWaypoint = {
  name: string
  stopType?: 'destination' | 'sightseeing'
  stayDays?: number
}

export type TripMetaPayload = {
  origin?: string
  destination?: string
  waypoints?: TripMetaWaypoint[]
  roundTrip?: boolean
  tripScope?: 'single' | 'multi'
  mode?: string
  days?: number
  travelers?: number
  budget?: number
  experienceLevel?: 'beginner' | 'experienced'
}

function looksLikeHtmlPayload(raw: string): boolean {
  const t = raw.trimStart().toLowerCase()
  return t.startsWith('<!doctype') || t.startsWith('<html') || t.startsWith('<head') || t.startsWith('<body')
}

function safeParseJsonPayload(raw: string): any | null {
  if (!raw || looksLikeHtmlPayload(raw)) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export async function askTravelAI(
  messages: any[],
  mode: 'chat' | 'itinerary' = 'chat',
  systemPrompt?: string,
  tripMeta?: TripMetaPayload
) {
  const timeoutMs = mode === 'itinerary' ? 60000 : 28000
  const payload = {
    messages,
    mode,
    ...(systemPrompt ? { systemPrompt } : {}),
    ...(tripMeta ? { tripMeta } : {}),
  }

  const endpoints = ['/api/travel-ai', '/api/travelai']
  let lastError: Error | null = null

  let authHeaders: Record<string, string> = {}
  try {
    const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : ''
    if (idToken) authHeaders = { Authorization: `Bearer ${idToken}` }
  } catch {}

  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      })

      const rawText = await res.text().catch(() => '')
      const parsed = safeParseJsonPayload(rawText)

      if (!res.ok) {
        const msg = parsed?.error
          ? String(parsed.error)
          : looksLikeHtmlPayload(rawText)
            ? `Planner service temporarily unavailable (HTTP ${res.status}). Please try again.`
            : rawText.slice(0, 220) || `Request failed (HTTP ${res.status})`
        lastError = new Error(msg)
        if (res.status === 404 || res.status === 502 || res.status === 503 || res.status === 504 || looksLikeHtmlPayload(rawText)) {
          if (res.status === 503) {
            await new Promise((r) => setTimeout(r, 900))
          }
          continue
        }
        throw lastError
      }

      if (!parsed) {
        lastError = new Error(
          'AI Trip Planner returned an unexpected HTML response. Please tap Create Itinerary again.'
        )
        continue
      }

      if (parsed.error) {
        throw new Error(String(parsed.error))
      }

      return parsed.text ?? parsed.reply
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.name === 'TimeoutError') {
        lastError = new Error('AI Trip Planner timed out while building your itinerary. Please try again.')
        continue
      }
      lastError = err instanceof Error ? err : new Error(String(err || 'TravelAI request failed'))
      if (!String(lastError.message).includes('Failed to fetch')) {
        throw lastError
      }
    }
  }

  throw lastError || new Error('Could not reach the AI Trip Planner right now. Please try again.')
}
