import { useState } from 'react'
import { askTravelAI } from '../services/travelAI'
import { exportTripToPDF } from '../utils/exportTripPDF'
import { addOngoingTripInStorage } from '../lib/tripStorage'

type DayPlan = {
  day: number
  title: string
  places: string[]
  activities: string[]
  distance: string
  cost: string
  tips: string
}

interface AITripPlannerGridProps {
  className?: string
  onOpenFullscreen?: () => void
  onTripCreated?: (trip: any) => void
}

export default function AITripPlannerGrid({ className, onOpenFullscreen, onTripCreated }: AITripPlannerGridProps = {}) {
  const [form, setForm] = useState({
    destination: '',
    days: '4',
    budget: '30000',
    travelers: '2',
    interest: 'Culture, Food, Nature'
  })
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [itinerary, setItinerary] = useState<{
    feasible?: boolean
    mismatchNotice?: string
    mismatchReasons?: string[]
    requestedDays?: number
    requestedBudget?: number
    parsedCost?: number
    totalCost: string
    totalDistance: string
    days: DayPlan[]
    overviewTips: string[]
  } | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const showToastMsg = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 3000)
  }

  const generate = async () => {
    if (!form.destination.trim()) return
    const reqDays = Math.max(1, parseInt(form.days || '1', 10) || 1)
    const reqBudget = Math.max(0, parseInt(form.budget || '0', 10) || 0)
    const travelersCount = Math.max(1, parseInt(form.travelers || '1', 10) || 1)

    setLoading(true)
    setErrorMsg(null)
    setItinerary(null)

    const prompt = `
    You are TravelAI. Check if this trip is realistically possible BEFORE building:
    Destination: ${form.destination}
    Requested Duration: ${reqDays} days
    Requested Total Budget: ₹${reqBudget} INR for ${travelersCount} travelers
    Interests: ${form.interest}

    HONESTY RULES:
    - Do NOT fake unrealistic cheap hotel/flight/travel prices or squeeze impossible distances into too few days.
    - If ${reqDays} days or ₹${reqBudget} INR is NOT realistically possible for ${travelersCount} traveler(s) to ${form.destination}, set "feasible": false, explain clearly why in "mismatchNotice" (stating requested vs real minimum), and build the plan with REAL days and REAL costs.
    - If realistic, set "feasible": true, "mismatchNotice": "", and match ${reqDays} days within ₹${reqBudget}.

    Return ONLY valid JSON in this exact format:
    {
      "feasible": true,
      "mismatchNotice": "",
      "totalCost": "₹X",
      "totalDistance": "X km",
      "days": [
        {
          "day": 1,
          "title": "Day 1 title",
          "places": ["Place1", "Place2"],
          "activities": ["Activity1", "Activity2"],
          "distance": "40 km",
          "cost": "₹5000",
          "tips": "Tip for day"
        }
      ],
      "overviewTips": ["Tip1", "Tip2", "Tip3"]
    }
    No extra text outside JSON.
    `

    try {
      const raw = await askTravelAI(prompt, [], {
        mode: 'itinerary',
        jsonMode: true,
        tripMeta: {
          destination: form.destination.trim(),
          days: reqDays,
          travelers: travelersCount,
          budget: reqBudget,
        },
      })
      const cleanedRaw = String(raw || '').replace(/```json\s*|```/gi, '').trim()
      const jsonStr = cleanedRaw.match(/\{[\s\S]*\}/)?.[0] || cleanedRaw
      const data = JSON.parse(jsonStr)
      if (!Array.isArray(data?.days) || data.days.length === 0) {
        throw new Error('Invalid itinerary structure')
      }

      const actualDays = data.days.length
      const parsedCost =
        parseInt(String(data.totalCost || data.recommendedBudget || '').replace(/[^0-9]/g, ''), 10) ||
        data.days.reduce((sum: number, d: any) => {
          const val = typeof d?.cost === 'number' ? d.cost : parseInt(String(d?.cost || '').replace(/[^0-9]/g, ''), 10) || 0
          return sum + val
        }, 0)

      const mismatchReasons: string[] = []
      const aiNotice = String(data.mismatchNotice || '').trim()
      if (aiNotice) mismatchReasons.push(aiNotice)
      if (actualDays !== reqDays && !aiNotice.toLowerCase().includes(`${actualDays} day`)) {
        mismatchReasons.push(
          `Requested ${reqDays} day(s), but realistic plan requires ${actualDays} day(s). Built with ${actualDays} real days.`
        )
      }
      if (reqBudget > 0 && parsedCost > reqBudget * 1.15) {
        if (!aiNotice.includes(parsedCost.toLocaleString('en-IN')) && !aiNotice.includes(String(parsedCost))) {
          mismatchReasons.push(
            `Entered budget ₹${reqBudget.toLocaleString('en-IN')} is below realistic minimum ₹${parsedCost.toLocaleString('en-IN')} for ${travelersCount} traveler(s). Built using real budget.`
          )
        }
      }

      const seenGridDays = new Set<number>()
      const cleanedDays: DayPlan[] = data.days
        .filter((d: any, i: number) => {
          const num = Number(d?.day) || i + 1
          if (seenGridDays.has(num)) return false
          seenGridDays.add(num)
          return true
        })
        .map((d: any, i: number) => {
          const costNum = typeof d?.cost === 'number' ? d.cost : parseInt(String(d?.cost || '').replace(/[^0-9]/g, ''), 10) || 0
          const distStr = typeof d?.distance === 'string' && d.distance
            ? d.distance
            : d?.distanceKm
              ? `${Math.round(Number(d.distanceKm) || 0)} km`
              : '40 km'
          const places = Array.isArray(d?.places) && d.places.length > 0
            ? d.places
            : Array.isArray(d?.stops)
              ? d.stops.map((s: any) => String(s?.name || '').trim()).filter(Boolean)
              : []
          return {
            day: i + 1,
            title: String(d?.title || `Step ${i + 1}`).replace(/^day\s*\d+\s*[:\-–—]?\s*/i, '').trim() || `Plan`,
            places,
            activities: Array.isArray(d?.activities) ? d.activities : [],
            distance: distStr,
            cost: typeof d?.cost === 'string' && d.cost.trim() ? d.cost : `₹${costNum.toLocaleString('en-IN')}`,
            tips: String(d?.tips || d?.tip || 'Start early to explore major sights comfortably.'),
          }
        })

      const totalDistNum = cleanedDays.reduce(
        (sum, d) => sum + (parseInt(String(d.distance || '').replace(/[^0-9]/g, ''), 10) || 0),
        0
      )

      const enriched = {
        ...data,
        days: cleanedDays,
        feasible: data.feasible !== false && mismatchReasons.length === 0,
        mismatchNotice: aiNotice,
        mismatchReasons,
        requestedDays: reqDays,
        requestedBudget: reqBudget,
        parsedCost,
        totalCost: data.totalCost || `₹${parsedCost.toLocaleString('en-IN')}`,
        totalDistance: data.totalDistance || `${totalDistNum.toLocaleString('en-IN')} km`,
        overviewTips: Array.isArray(data.overviewTips)
          ? data.overviewTips
          : Array.isArray(data.localGuideTips)
            ? data.localGuideTips
            : [],
      }
      setItinerary(enriched)
      saveTripToStorage(enriched)
    } catch {
      setErrorMsg('Could not generate a verified itinerary for these details. Please check your destination, days, and budget and try again.')
    } finally {
      setLoading(false)
    }
  }

  const saveTripToStorage = (planData: any) => {
    try {
      const savedTrip = {
        id: 'grid_trip_' + Date.now(),
        name: form.destination,
        destination: form.destination,
        title: `${form.destination} • ${form.days} Days Itinerary`,
        startDate: new Date().toISOString().split('T')[0],
        duration: `${form.days} Days`,
        totalBudget: planData.totalCost || `₹${form.budget}`,
        totalDistance: planData.totalDistance || '',
        status: 'Planned',
        completedDays: [],
        days: planData.days?.map((d: DayPlan) => ({
          day: d.day,
          title: d.title,
          cost: d.cost,
          distances: [d.distance],
          main: d.activities,
          nearby: d.places,
          optional: [d.tips],
          food: d.tips
        })),
        savedAt: new Date().toISOString()
      }

      addOngoingTripInStorage(savedTrip)
      window.dispatchEvent(new Event('storage'))

      if (onTripCreated) {
        onTripCreated(savedTrip)
      }
    } catch (e) {
      console.warn('Failed to save grid trip:', e)
    }
  }

  const handleExportPDF = () => {
    if (!itinerary) return
    exportTripToPDF({
      destination: form.destination,
      title: `${form.destination} • ${form.days} Days Itinerary`,
      duration: `${form.days} Days`,
      totalBudget: itinerary.totalCost,
      totalDistance: itinerary.totalDistance,
      status: 'Planned',
      days: itinerary.days.map(d => ({
        day: d.day,
        title: d.title,
        cost: d.cost,
        distances: [d.distance],
        main: d.activities,
        nearby: d.places,
        food: d.tips
      })),
      notes: itinerary.overviewTips?.join('\n• ')
    })
    showToastMsg('PDF Itinerary Exported! 📄')
  }

  // GRID TILE VIEW - Before generation
  if (!itinerary && !loading) {
    return (
      <div className={`bg-white rounded-[20px] border border-blue-200/80 p-4 shadow-xs relative font-sans ${className || 'col-span-2'}`}>
        {toast && (
          <div className="absolute top-2 right-2 text-xs bg-slate-900 text-white px-3 py-1.5 rounded-full font-medium z-10 animate-in fade-in">
            {toast}
          </div>
        )}

        <div className="flex justify-between items-center mb-3">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-full bg-blue-50 text-[#0072FF] flex items-center justify-center font-bold text-sm">
              ✨
            </span>
            <h2 className="font-bold text-[16px] text-[#0B2D3A]">AI Trip Planner</h2>
          </div>
          {onOpenFullscreen && (
            <button
              onClick={onOpenFullscreen}
              className="text-xs font-semibold text-[#0072FF] hover:underline cursor-pointer"
            >
              Full Screen ↗
            </button>
          )}
        </div>

        {/* Quick Destination Suggestions */}
        <div className="flex gap-1.5 mb-3 overflow-x-auto pb-1 no-scrollbar">
          {['Bali', 'Kerala', 'Kedarnath', 'Goa', 'Japan', 'Manali', 'Dubai'].map(city => (
            <button
              key={city}
              type="button"
              onClick={() => setForm(prev => ({ ...prev, destination: city }))}
              className={`px-2.5 py-1 rounded-full text-xs font-medium shrink-0 cursor-pointer transition-colors border ${
                form.destination === city
                  ? 'bg-blue-50 border-[#0A84FF] text-[#0A84FF] font-bold'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {city}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="col-span-2">
            <input
              value={form.destination}
              onChange={e => setForm({ ...form, destination: e.target.value })}
              onKeyDown={e => e.key === 'Enter' && generate()}
              placeholder="Where to go? e.g. Bali, Kerala"
              className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-[#0A84FF] font-medium placeholder:text-slate-400"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Duration</label>
            <input
              value={form.days}
              onChange={e => setForm({ ...form, days: e.target.value })}
              placeholder="Days (e.g. 4)"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#0A84FF] font-medium"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Budget INR (₹)</label>
            <input
              value={form.budget}
              onChange={e => setForm({ ...form, budget: e.target.value })}
              placeholder="Budget INR"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#0A84FF] font-medium"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Travelers</label>
            <input
              value={form.travelers}
              onChange={e => setForm({ ...form, travelers: e.target.value })}
              placeholder="Travelers (e.g. 2)"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#0A84FF] font-medium"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Interests</label>
            <input
              value={form.interest}
              onChange={e => setForm({ ...form, interest: e.target.value })}
              placeholder="Interests"
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#0A84FF] font-medium"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="mt-3 bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800 font-medium">
            {errorMsg}
          </div>
        )}

        <button
          onClick={generate}
          disabled={!form.destination.trim()}
          className="w-full mt-3 bg-[#0A84FF] hover:bg-blue-600 disabled:opacity-40 text-white rounded-full py-3 font-bold text-sm cursor-pointer shadow-xs transition-all flex items-center justify-center gap-1.5"
        >
          <span>✨</span>
          <span>Create Itinerary</span>
        </button>
      </div>
    )
  }

  // LOADING VIEW
  if (loading) {
    return (
      <div className={`bg-white rounded-[20px] border border-blue-200 p-6 text-center space-y-2 animate-in fade-in font-sans shadow-xs ${className || 'col-span-2'}`}>
        <div className="w-10 h-10 border-3 border-[#0A84FF] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
        <div className="font-bold text-[#0B2D3A] text-sm animate-pulse">TravelAI is creating your trip...</div>
        <div className="text-xs text-gray-500">
          Using TravelAI data • Calculating distance & costing for {form.destination}
        </div>
      </div>
    )
  }

  // RESULT VIEW - After generation, uses only TravelAI data
  return (
    <div className={`bg-[#F7F8FA] rounded-[20px] border border-slate-200 p-4 font-sans animate-in fade-in duration-200 space-y-3.5 ${className || 'col-span-2'}`}>
      {toast && (
        <div className="text-xs bg-slate-900 text-white px-3 py-1.5 rounded-full font-medium text-center animate-in fade-in">
          {toast}
        </div>
      )}

      <div className="flex justify-between items-center">
        <div>
          <h2 className="font-extrabold text-[#0B2D3A] text-base">
            {form.destination} • {itinerary?.days?.length || form.days} Days
          </h2>
          <span className="text-[11px] text-slate-400 font-medium">Saved to Your Tracked Trips ✓</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleExportPDF}
            className="text-xs bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-full px-3 py-1 font-bold cursor-pointer transition-colors shadow-2xs"
            title="Download PDF"
          >
            📄 PDF
          </button>
          <button
            onClick={() => setItinerary(null)}
            className="text-xs bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-full px-3 py-1 font-bold cursor-pointer transition-colors shadow-2xs"
          >
            New
          </button>
        </div>
      </div>

      {itinerary && (itinerary.feasible === false || (itinerary.mismatchReasons && itinerary.mismatchReasons.length > 0)) && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 space-y-1.5">
          <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
            <span>⚠️</span>
            <span>Budget or Days Adjusted to Realistic Plan</span>
          </div>
          {itinerary.mismatchReasons?.map((r, i) => (
            <p key={i} className="text-[11px] text-amber-900 leading-relaxed">
              {r}
            </p>
          ))}
          <div className="text-[11px] font-semibold text-amber-950 pt-0.5">
            Your input: {itinerary.requestedDays}d · ₹{(itinerary.requestedBudget || 0).toLocaleString('en-IN')} → Built plan: {itinerary.days.length}d · {itinerary.totalCost}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        <div className="bg-white rounded-xl p-2.5 text-center border border-slate-200/80 shadow-2xs">
          <div className="text-[10px] uppercase font-bold text-gray-400">Total Cost</div>
          <div className="font-bold text-sm text-[#0B2D3A] mt-0.5 truncate">{itinerary?.totalCost}</div>
        </div>
        <div className="bg-white rounded-xl p-2.5 text-center border border-slate-200/80 shadow-2xs">
          <div className="text-[10px] uppercase font-bold text-gray-400">Distance</div>
          <div className="font-bold text-sm text-[#0A84FF] mt-0.5 truncate">{itinerary?.totalDistance}</div>
        </div>
        <div className="bg-white rounded-xl p-2.5 text-center border border-slate-200/80 shadow-2xs">
          <div className="text-[10px] uppercase font-bold text-gray-400">Travelers</div>
          <div className="font-bold text-sm text-[#0B2D3A] mt-0.5">{form.travelers}</div>
        </div>
      </div>

      <div className="space-y-3">
        {itinerary?.days.map(d => (
          <div key={d.day} className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-2">
            <div className="flex justify-between items-start gap-2">
              <b className="text-sm text-[#0B2D3A]">
                Day {d.day}: {d.title}
              </b>
              <span className="text-xs font-extrabold bg-[#F0F0F0] text-slate-700 rounded-full px-2.5 py-0.5 shrink-0">
                {d.cost}
              </span>
            </div>
            {d.places && d.places.length > 0 && (
              <div className="text-xs text-slate-600">
                <span className="text-gray-400 font-semibold">Places: </span>
                <span className="font-medium text-[#0A84FF]">{d.places.join(' → ')}</span>
              </div>
            )}
            {d.distance && (
              <div className="text-xs text-slate-600">
                <span className="text-gray-400 font-semibold">Distance: </span>
                <span className="font-medium">{d.distance}</span>
              </div>
            )}
            {d.activities && d.activities.length > 0 && (
              <div className="pt-1 space-y-1">
                {d.activities.map((a, i) => (
                  <div key={i} className="text-xs flex gap-2 text-slate-700 leading-relaxed">
                    <span className="text-blue-500">•</span>
                    <span>{a}</span>
                  </div>
                ))}
              </div>
            )}
            {d.tips && (
              <div className="bg-[#F7F8FA] border border-slate-100 rounded-xl p-2.5 text-[11px] text-slate-700 leading-relaxed">
                💡 <span className="font-medium">{d.tips}</span>
              </div>
            )}
          </div>
        ))}
      </div>

      {itinerary?.overviewTips && itinerary.overviewTips.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-1.5">
          <b className="text-sm text-[#0B2D3A]">Pro Tips & Recommendations</b>
          {itinerary.overviewTips.map((t, i) => (
            <div key={i} className="text-xs flex gap-2 text-slate-600 leading-relaxed">
              <span className="text-amber-500">•</span>
              <span>{t}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2 pt-1">
        <button
          onClick={handleExportPDF}
          className="flex-1 bg-white hover:bg-slate-50 border border-slate-300 text-[#0B2D3A] rounded-full py-3 font-bold text-xs sm:text-sm cursor-pointer shadow-xs transition-colors flex items-center justify-center gap-1.5"
        >
          <span>📄</span>
          <span>Export PDF</span>
        </button>
        <button
          onClick={() => setItinerary(null)}
          className="flex-1 bg-[#0B2D3A] hover:bg-black text-white rounded-full py-3 font-bold text-xs sm:text-sm cursor-pointer shadow-md transition-colors"
        >
          Plan Another Trip
        </button>
      </div>
    </div>
  )
}
