import { useState } from 'react'
import AITripPlanner from '../components/AITripPlanner'

interface AITripPlannerScreenProps {
  onClose?: () => void
}

export default function AITripPlannerScreen({ onClose }: AITripPlannerScreenProps = {}) {
  const [started, setStarted] = useState(false)
  const [selectedTrip, setSelectedTrip] = useState<any>(null)
  const [trips, setTrips] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('polar_trips')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed
      }
      // Also check travelmate_trips
      const tm = localStorage.getItem('travelmate_trips')
      if (tm) {
        const parsed = JSON.parse(tm)
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((item: any) => ({
            name: item.destination || item.name || 'Trip',
            destinations: [item.destination || item.name || 'Trip'],
            startDate: item.startDate || '2026-12-06',
            endDate: item.endDate || '',
            ...item
          }))
        }
      }
    } catch {}
    return []
  })

  if (started || selectedTrip) {
    return (
      <AITripPlanner
        initialTrip={selectedTrip || undefined}
        onClose={() => {
          setStarted(false)
          setSelectedTrip(null)
        }}
        onCreated={(t: any) => {
          const newTrips = [t, ...trips.filter((x: any) => x.name !== t.name)]
          setTrips(newTrips)
          localStorage.setItem('polar_trips', JSON.stringify(newTrips))
          setStarted(false)
          setSelectedTrip(null)
        }}
      />
    )
  }

  return (
    <div className="min-h-screen bg-white flex flex-col font-sans">
      <div className="h-[56px] px-4 flex items-center justify-between border-b border-slate-100 sticky top-0 z-10 bg-white">
        <div className="flex items-center gap-3">
          {onClose && (
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700 text-sm font-bold cursor-pointer"
            >
              ←
            </button>
          )}
          <b className="text-[18px] text-[#0B2D3A]">AI Trip Planner</b>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900 text-xs font-semibold cursor-pointer"
          >
            ✕
          </button>
        )}
      </div>

      {trips.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center animate-in fade-in duration-200">
          <div className="w-full max-w-sm h-[220px] bg-[#E6F4F1] rounded-[24px] flex items-center justify-center mb-6 shadow-inner">
            <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center text-3xl shadow-sm">
              🗺️
            </div>
          </div>
          <h2 className="text-[22px] font-bold text-[#0B2D3A]">Plan your first trip</h2>
          <p className="text-sm text-gray-500 mt-2 max-w-xs">
            Create trips like Polarsteps, add stays, flights, spots and generate AI itinerary
          </p>
          <button
            onClick={() => {
              setSelectedTrip(null)
              setStarted(true)
            }}
            className="mt-8 w-full max-w-sm bg-[#FF1744] hover:bg-[#E0103A] text-white rounded-full py-4 font-bold shadow-md cursor-pointer transition-all"
          >
            New trip
          </button>
        </div>
      ) : (
        <div className="p-4 space-y-3 max-w-xl mx-auto w-full animate-in fade-in duration-200">
          <button
            onClick={() => {
              setSelectedTrip(null)
              setStarted(true)
            }}
            className="w-full bg-[#FF1744] hover:bg-[#E0103A] text-white rounded-full py-3.5 font-bold shadow-md cursor-pointer transition-all text-sm flex items-center justify-center gap-1.5"
          >
            <span>+</span>
            <span>New trip</span>
          </button>

          <div className="space-y-2.5 pt-2">
            {trips.map((t, i) => (
              <div
                key={i}
                onClick={() => setSelectedTrip(t)}
                className="border border-slate-200 rounded-2xl p-4 flex justify-between items-center hover:bg-slate-50 cursor-pointer shadow-2xs transition-all"
              >
                <div>
                  <b className="text-base text-[#0B2D3A] block">{t.name}</b>
                  <div className="text-xs text-gray-500 mt-0.5">
                    {t.startDate ? `Starts ${t.startDate}` : 'Upcoming trip'}
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-xs font-semibold text-[#0A84FF] bg-blue-50 px-2.5 py-1 rounded-full">
                    {t.destinations?.join(', ') || t.destination || 'Destination'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
