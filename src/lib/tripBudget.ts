import { findTripRegistryMeta } from '../data/tripRegistry'
import { inferCountryFromTrip } from './countries'
import { loadTripExpenses } from '../types/tripExpense'

/**
 * Safely parse currency / budget strings into INR integer amounts.
 * Handles numbers, "₹25,000", "25k", "₹1.2L", "1.5 lakh", "20000 - 30000", etc.
 */
export function parseTripBudgetAmount(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Math.round(val) : 0
  }
  const raw = String(val || '').trim()
  if (!raw) return 0

  // Ignore pure non-numeric placeholder labels like "See AI Breakdown"
  if (!/\d/.test(raw)) return 0

  const cleaned = raw.replace(/,/g, '').trim()

  // Handle Lakh notation: e.g. "1.5L", "₹2.1 lakh", "1.2 lacs"
  const lakhMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*(?:l\b|lac|lacs|lakh|lakhs)/i)
  if (lakhMatch) {
    const num = parseFloat(lakhMatch[1])
    if (Number.isFinite(num) && num > 0) return Math.round(num * 100000)
  }

  // Handle K notation: e.g. "25k", "₹16.5k"
  const kMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*k\b/i)
  if (kMatch) {
    const num = parseFloat(kMatch[1])
    if (Number.isFinite(num) && num > 0) return Math.round(num * 1000)
  }

  // Handle range like "20000 - 30000" -> midpoint
  const rangeMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)/)
  if (rangeMatch) {
    const a = parseFloat(rangeMatch[1])
    const b = parseFloat(rangeMatch[2])
    if (Number.isFinite(a) && Number.isFinite(b) && b >= a && a > 0) {
      return Math.round((a + b) / 2)
    }
  }

  // Standard currency/number match (stops before second unrelated number)
  const plainMatch = cleaned.match(/(?:₹|rs\.?|inr|\$|€|£|¥)?\s*(\d+(?:\.\d+)?)/i)
  if (plainMatch) {
    const num = parseFloat(plainMatch[1])
    if (Number.isFinite(num) && num > 0) return Math.round(num)
  }

  return 0
}

function getDaysCountForBudget(trip: any): number {
  if (typeof trip?.daysCount === 'number' && trip.daysCount > 0) return trip.daysCount
  if (typeof trip?.duration_days === 'number' && trip.duration_days > 0) return trip.duration_days
  if (typeof trip?.days === 'number' && trip.days > 0) return trip.days
  if (Array.isArray(trip?.itinerary) && trip.itinerary.length > 0) return trip.itinerary.length
  if (Array.isArray(trip?.days) && trip.days.length > 0) return trip.days.length
  if (typeof trip?.duration === 'string') {
    const m = trip.duration.match(/(\d+)/)
    if (m) {
      const n = parseInt(m[1], 10)
      if (n > 0) return n
    }
  }
  return 1
}

function sumDayCosts(trip: any): number {
  const days =
    Array.isArray(trip?.itinerary) && trip.itinerary.length > 0
      ? trip.itinerary
      : Array.isArray(trip?.days)
        ? trip.days
        : []
  if (days.length === 0) return 0
  return days.reduce((sum: number, d: any) => {
    const c = parseTripBudgetAmount(d?.cost ?? d?.budget ?? d?.estimatedCost)
    return sum + c
  }, 0)
}

function sumExpenseItems(items: any[]): number {
  if (!Array.isArray(items) || items.length === 0) return 0
  return items.reduce((sum: number, item: any) => {
    const amt = parseTripBudgetAmount(item?.amount ?? item?.cost)
    return sum + amt
  }, 0)
}

function parseBudgetFromText(text: unknown): number {
  const str = String(text || '').trim()
  if (!str) return 0

  // Prefer explicitly labelled budget / total cost lines
  const labelled = str.match(
    /(?:total\s+(?:estimated\s+)?(?:cost|budget)|budget|real\s+est\.?)\s*[:\-–—]?\s*(₹?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|l|lac|lacs|lakh|lakhs)?)/i
  )
  if (labelled) {
    const amt = parseTripBudgetAmount(labelled[1])
    if (amt >= 500) return amt
  }

  // Match explicit ₹ amounts in text
  const rupeeMatches = Array.from(str.matchAll(/₹\s*(\d[\d,]*(?:\.\d+)?\s*(?:k|l|lac|lacs|lakh|lakhs)?)/gi))
  if (rupeeMatches.length > 0) {
    const vals = rupeeMatches
      .map((m) => parseTripBudgetAmount(m[1]))
      .filter((n) => n >= 500)
    if (vals.length > 0) return Math.max(...vals)
  }

  return 0
}

/**
 * Resolves a realistic INR budget for any trip (Kerala, AI-planned, legacy, synced, or preset).
 * Ensures Globe Quick Review, TripCard, and TripDetailScreen stay consistent and never show a missing budget.
 */
export function resolveTripBudgetInr(trip: any): number {
  if (!trip) return 25000

  // 1. Check explicit total budget / cost fields
  const explicitCandidates = [
    trip?.totalCost,
    trip?.totalBudgetInr,
    trip?.totalBudget,
    trip?.budgetTotal,
    trip?.estimatedBudget,
    trip?.recommendedBudget,
    trip?.requestedBudget,
    trip?.budget,
    trip?.cost,
    trip?.total_budget,
    trip?.total_cost,
    trip?.budget_inr,
  ]

  let parsedExplicit = 0
  for (const cand of explicitCandidates) {
    const amt = parseTripBudgetAmount(cand)
    if (amt >= 500) {
      parsedExplicit = amt
      break
    }
    if (amt > 0 && parsedExplicit === 0) {
      parsedExplicit = amt
    }
  }
  if (parsedExplicit >= 500) return parsedExplicit

  // 2. Per-person budget * travelers count
  const perPerson = parseTripBudgetAmount(trip?.budgetPerPerson)
  if (perPerson >= 500) {
    const travelers = Math.max(1, parseInt(String(trip?.travelers || '1'), 10) || 1)
    return perPerson * travelers
  }

  // 3. Itemized day-wise itinerary costs
  const daysCostSum = sumDayCosts(trip)
  if (daysCostSum >= 500) return daysCostSum

  // 4. Inline or localStorage expenses logged for this trip
  const inlineExpSum = sumExpenseItems(trip?.expenses)
  if (inlineExpSum >= 500) return inlineExpSum

  const tripId = String(trip?.id || trip?.destination || trip?.title || '').trim()
  if (tripId) {
    const storedExpenses = loadTripExpenses(tripId, [])
    const storedExpSum = sumExpenseItems(storedExpenses)
    if (storedExpSum >= 500) return storedExpSum
  }

  // 5. Extract from description or legacy markdown rawText
  const fromDesc = parseBudgetFromText(trip?.description)
  if (fromDesc >= 500) return fromDesc

  const fromRaw = parseBudgetFromText(trip?.rawText)
  if (fromRaw >= 500) return fromRaw

  // 6. Built-in trip registry metadata fallback
  const regKey = String(trip?.id || trip?.destination || trip?.title || '').trim()
  const regMeta = regKey ? findTripRegistryMeta(regKey) : null
  if (regMeta && regMeta.totalBudgetInr > 0) {
    return regMeta.totalBudgetInr
  }

  if (parsedExplicit > 0) {
    return parsedExplicit
  }

  // 7. Deterministic realistic fallback scaled by trip duration & domestic/international scope
  const daysCount = getDaysCountForBudget(trip)
  const country = inferCountryFromTrip(trip).toLowerCase()
  const isInternational =
    typeof trip?.isInternational === 'boolean'
      ? trip.isInternational
      : country !== 'india' && country !== ''

  return Math.max(isInternational ? 45000 : 12000, daysCount * (isInternational ? 22000 : 5000))
}
