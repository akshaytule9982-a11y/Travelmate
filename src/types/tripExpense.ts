import { askTravelAI } from '../hooks/useTravelAI'

export type ExpenseCategoryKey = 'transport' | 'stay' | 'food' | 'activities' | 'other'

export interface TripExpenseItem {
  id: string
  title: string
  amount: number
  category: ExpenseCategoryKey
  date: string
  dayNumber?: number
  paymentMethod: 'UPI' | 'Cash' | 'Card'
  notes?: string
  createdAt: number
}

export interface CategoryMeta {
  key: ExpenseCategoryKey
  name: string
  icon: string
  color: string
  bgColor: string
  description: string
}

export const EXPENSE_CATEGORIES: Record<ExpenseCategoryKey, CategoryMeta> = {
  transport: {
    key: 'transport',
    name: 'Transport',
    icon: '🚆',
    color: '#0072FF',
    bgColor: 'bg-blue-50 text-blue-700 border-blue-200',
    description: 'Flights, trains, cabs, transfers, and fuel'
  },
  stay: {
    key: 'stay',
    name: 'Stay',
    icon: '🏨',
    color: '#8B5CF6',
    bgColor: 'bg-purple-50 text-purple-700 border-purple-200',
    description: 'Hotels, resorts, camps, and homestays'
  },
  food: {
    key: 'food',
    name: 'Food',
    icon: '🍲',
    color: '#F59E0B',
    bgColor: 'bg-amber-50 text-amber-700 border-amber-200',
    description: 'Restaurants, street food, cafes, and snacks'
  },
  activities: {
    key: 'activities',
    name: 'Activities',
    icon: '🎟️',
    color: '#10B981',
    bgColor: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    description: 'Entry tickets, tours, passes, and experiences'
  },
  other: {
    key: 'other',
    name: 'Shopping & Other',
    icon: '🛍️',
    color: '#EC4899',
    bgColor: 'bg-pink-50 text-pink-700 border-pink-200',
    description: 'Souvenirs, SIM cards, tips, and miscellaneous'
  }
}

export const DEFAULT_KEDARNATH_EXPENSES: TripExpenseItem[] = [
  {
    id: 'exp-1',
    title: 'Pune to Haridwar AC Train Tickets (2 Pax)',
    amount: 4800,
    category: 'transport',
    date: 'Day 1 • 2026-10-18',
    dayNumber: 1,
    paymentMethod: 'Card',
    notes: 'IRCTC booking for 12147 Express',
    createdAt: 1729240000000
  },
  {
    id: 'exp-2',
    title: 'Haridwar to Guptkashi Shared Bolero Taxi',
    amount: 2400,
    category: 'transport',
    date: 'Day 2 • 2026-10-19',
    dayNumber: 2,
    paymentMethod: 'Cash',
    notes: 'Driver negotiated fare from Haridwar stand',
    createdAt: 1729326400000
  },
  {
    id: 'exp-3',
    title: 'Haridwar Riverside Hotel (1 Night)',
    amount: 2200,
    category: 'stay',
    date: 'Day 1 • 2026-10-18',
    dayNumber: 1,
    paymentMethod: 'UPI',
    notes: 'Near Har Ki Pauri ghat',
    createdAt: 1729250000000
  },
  {
    id: 'exp-4',
    title: 'GMVN Kedarnath Base Cottage & Camps (2 Nights)',
    amount: 3200,
    category: 'stay',
    date: 'Day 3-4 • 2026-10-21',
    dayNumber: 3,
    paymentMethod: 'Card',
    notes: 'Official GMVN government tent booking with thermal blankets',
    createdAt: 1729420000000
  },
  {
    id: 'exp-5',
    title: 'Garhwali Thalis & Local Meals (Days 1–3)',
    amount: 2100,
    category: 'food',
    date: 'Day 1–3 • 2026-10-20',
    dayNumber: 2,
    paymentMethod: 'UPI',
    notes: 'Mandua ki roti, chainsoo, and dal',
    createdAt: 1729350000000
  },
  {
    id: 'exp-6',
    title: 'High-Altitude Ginger Tea, Dry Fruits & Hydration',
    amount: 1500,
    category: 'food',
    date: 'Day 4 • 2026-10-21',
    dayNumber: 4,
    paymentMethod: 'Cash',
    notes: 'Energy bars, glucose, and hot tea stops along 16km trek',
    createdAt: 1729450000000
  },
  {
    id: 'exp-7',
    title: 'Kedarnath Temple Special Rudrabhishek Pooja',
    amount: 1100,
    category: 'activities',
    date: 'Day 4 • 2026-10-21',
    dayNumber: 4,
    paymentMethod: 'UPI',
    notes: 'Temple committee official token receipt',
    createdAt: 1729470000000
  },
  {
    id: 'exp-8',
    title: 'Trek Walking Poles & Rain Ponchos Rental',
    amount: 1150,
    category: 'activities',
    date: 'Day 3 • 2026-10-20',
    dayNumber: 3,
    paymentMethod: 'Cash',
    notes: 'Gaurikund starting point rental deposit',
    createdAt: 1729390000000
  }
]

function parsePositiveNum(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.round(val))
  const parsed = parseInt(String(val || '0').replace(/[^0-9]/g, ''), 10)
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0
}

/**
 * Derives realistic trip-specific expenses directly from a TravelAI planned itinerary
 * (or matched registry defaults) — NEVER falls back to Kedarnath for other destinations.
 */
export function buildExpensesFromTripPlan(
  trip: any,
  registryDefaults?: TripExpenseItem[]
): TripExpenseItem[] {
  if (Array.isArray(trip?.expenses) && trip.expenses.length > 0) {
    return trip.expenses
  }

  const destination = String(trip?.destination || trip?.name || trip?.title || 'Destination').trim()
  const origin = String(trip?.origin || '').trim()
  const mode = String(trip?.mode || 'Travel').trim()
  const rawDays: any[] =
    Array.isArray(trip?.itinerary) && trip.itinerary.length > 0
      ? trip.itinerary
      : Array.isArray(trip?.days)
        ? trip.days
        : []

  const totalBudget =
    parsePositiveNum(trip?.totalCost) ||
    parsePositiveNum(trip?.totalBudget) ||
    parsePositiveNum(trip?.totalBudgetInr)

  if (rawDays.length > 0) {
    const now = Date.now()
    const items: TripExpenseItem[] = []
    const payDefault: 'Card' | 'UPI' =
      trip?.isInternational || String(trip?.localCurrency || 'INR') !== 'INR' ? 'Card' : 'UPI'

    rawDays.forEach((d: any, idx: number) => {
      const dayNum = typeof d?.day === 'number' ? d.day : idx + 1
      const dayCost =
        parsePositiveNum(d?.cost) ||
        (totalBudget > 0 ? Math.round(totalBudget / rawDays.length) : 4500)
      const route = String(d?.route || `${origin ? `${origin} → ` : ''}${destination}`).trim()
      const title = String(d?.title || `Day ${dayNum} in ${destination}`).trim()
      const firstActivity = Array.isArray(d?.activities) && d.activities[0]
        ? String(d.activities[0]).trim()
        : Array.isArray(d?.main) && d.main[0]
          ? String(d.main[0]).trim()
          : title

      const dateLabel = `Day ${dayNum}${trip?.startDate ? ` • ${trip.startDate}` : ''}`

      if (idx === 0) {
        const transportAmt = Math.max(500, Math.round(dayCost * 0.55))
        const stayAmt = Math.max(500, dayCost - transportAmt)
        items.push({
          id: `ai-exp-${dayNum}-tr-${now}`,
          title: `${mode} & Local Transfers: ${route}`,
          amount: transportAmt,
          category: 'transport',
          date: dateLabel,
          dayNumber: dayNum,
          paymentMethod: payDefault,
          notes: `Planned via TravelAI for ${destination}`,
          createdAt: now - idx * 2000
        })
        items.push({
          id: `ai-exp-${dayNum}-st-${now}`,
          title: `${destination} Stay & Check-in (Day ${dayNum})`,
          amount: stayAmt,
          category: 'stay',
          date: dateLabel,
          dayNumber: dayNum,
          paymentMethod: payDefault,
          notes: title,
          createdAt: now - idx * 2000 - 100
        })
      } else {
        const activityAmt = Math.max(400, Math.round(dayCost * 0.55))
        const foodAmt = Math.max(300, dayCost - activityAmt)
        items.push({
          id: `ai-exp-${dayNum}-act-${now}`,
          title: `${firstActivity} (${destination})`,
          amount: activityAmt,
          category: 'activities',
          date: dateLabel,
          dayNumber: dayNum,
          paymentMethod: payDefault,
          notes: `Day ${dayNum}: ${title}`,
          createdAt: now - idx * 2000
        })
        items.push({
          id: `ai-exp-${dayNum}-fd-${now}`,
          title: `${destination} Local Dining & Refreshments (Day ${dayNum})`,
          amount: foodAmt,
          category: 'food',
          date: dateLabel,
          dayNumber: dayNum,
          paymentMethod: 'Card',
          notes: route,
          createdAt: now - idx * 2000 - 100
        })
      }
    })

    if (items.length > 0) return items
  }

  if (Array.isArray(registryDefaults) && registryDefaults.length > 0) {
    return registryDefaults
  }

  return []
}

/**
 * Uses TravelAI to generate itemized trip-specific expenses in INR matching the user's
 * planned origin, destination, mode, itinerary, and total budget.
 */
export async function generateExpensesWithTravelAI(trip: any): Promise<TripExpenseItem[]> {
  const destination = String(trip?.destination || trip?.name || trip?.title || 'Destination').trim()
  const origin = String(trip?.origin || 'Pune').trim()
  const mode = String(trip?.mode || 'Trip').trim()
  const daysCount = Number(trip?.daysCount || trip?.days?.length || trip?.itinerary?.length || 4)
  const totalBudget =
    parsePositiveNum(trip?.totalCost) ||
    parsePositiveNum(trip?.totalBudget) ||
    parsePositiveNum(trip?.totalBudgetInr) ||
    25000
  const itineraryList: any[] = Array.isArray(trip?.itinerary)
    ? trip.itinerary
    : Array.isArray(trip?.days)
      ? trip.days
      : Array.isArray(trip?.itineraryWeather)
        ? trip.itineraryWeather
        : []

  const itineraryBrief = itineraryList
    .slice(0, 8)
    .map((d: any, i: number) => `Day ${d.day || i + 1}: ${d.title || d.route || destination}`)
    .join('; ')

  const prompt = `Generate realistic itemized trip expenses in Indian Rupees (INR) for this exact trip:
Origin: ${origin}
Destination: ${destination}
Duration: ${daysCount} days
Travel Mode: ${mode}
Target Total Budget: ₹${totalBudget} INR
Planned Itinerary: ${itineraryBrief || destination}

Return ONLY valid JSON:
{"expenses":[{"title":"string specific to ${destination}","amount":number,"category":"transport"|"stay"|"food"|"activities"|"other","dayNumber":number,"paymentMethod":"Card"|"UPI"|"Cash","notes":"short note with local currency if international"}]}`

  const raw = await askTravelAI(
    [{ role: 'user', parts: [{ text: prompt }] }],
    'chat',
    'You are TravelAI Expense Tracker. Return ONLY valid JSON with no markdown, no code fences, and realistic location-specific costs summing near the target budget.'
  )

  const cleaned = String(raw || '').replace(/```json|```/gi, '').trim()
  const match = cleaned.match(/\{[\s\S]*\}/)
  const parsed = JSON.parse(match ? match[0] : cleaned)
  const arr: any[] = Array.isArray(parsed?.expenses) ? parsed.expenses : []
  const now = Date.now()
  const validCategories: ExpenseCategoryKey[] = ['transport', 'stay', 'food', 'activities', 'other']
  const validMethods = ['UPI', 'Cash', 'Card'] as const

  return arr
    .map((e: any, idx: number) => {
      const cat: ExpenseCategoryKey = validCategories.includes(e?.category)
        ? e.category
        : 'other'
      const pm = validMethods.includes(e?.paymentMethod) ? e.paymentMethod : 'Card'
      const dayNum = Math.max(1, Number(e?.dayNumber) || 1)
      return {
        id: `ai-exp-${now}-${idx}`,
        title: String(e?.title || `${destination} Expense`).trim(),
        amount: Math.max(100, parsePositiveNum(e?.amount) || 1000),
        category: cat,
        date: `Day ${dayNum}${trip?.startDate ? ` • ${trip.startDate}` : ''}`,
        dayNumber: dayNum,
        paymentMethod: pm,
        notes: e?.notes ? String(e.notes).trim() : undefined,
        createdAt: now - idx * 500
      }
    })
    .filter(item => item.title.length > 0 && item.amount > 0)
}

export function getTripStorageKey(tripId: string): string {
  return `travelmate_trip_expenses_${tripId || 'kedarnath'}`
}

export function loadTripExpenses(
  tripId: string,
  fallbackItems?: TripExpenseItem[]
): TripExpenseItem[] {
  try {
    const key = getTripStorageKey(tripId)
    const raw = localStorage.getItem(key)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const isKedar = String(tripId || '').toLowerCase().includes('kedar')
        const isStaleKedar =
          !isKedar &&
          parsed.some(
            (e: any) =>
              e?.id === 'exp-4' ||
              e?.id === 'exp-7' ||
              String(e?.title || '').toLowerCase().includes('kedarnath')
          )
        if (!isStaleKedar) {
          return parsed
        }
      }
    }
    if (Array.isArray(fallbackItems)) {
      return fallbackItems
    }
    return String(tripId || '').toLowerCase().includes('kedar')
      ? DEFAULT_KEDARNATH_EXPENSES
      : []
  } catch (err) {
    console.error('Error loading expenses from localStorage', err)
    if (Array.isArray(fallbackItems)) return fallbackItems
    return String(tripId || '').toLowerCase().includes('kedar')
      ? DEFAULT_KEDARNATH_EXPENSES
      : []
  }
}

export function saveTripExpenses(tripId: string, items: TripExpenseItem[]): void {
  try {
    const key = getTripStorageKey(tripId)
    localStorage.setItem(key, JSON.stringify(items))
  } catch (err) {
    console.error('Error saving expenses to localStorage', err)
  }
}
