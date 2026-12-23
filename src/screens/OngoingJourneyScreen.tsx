import { useState } from 'react'
import { CheckCircle2, Plus, Trash2 } from 'lucide-react'
import TripDetailScreen from '../components/TripDetailScreen'
import TripCard from '../components/TripCard'

export default function OngoingJourneyScreen({
  trips,
  onBack,
  onFinish,
  onUpdateTrip,
  onDeleteTrip,
  onPlanNew,
}: {
  trips: any[]
  onBack: () => void
  onFinish: (t: any) => void
  onUpdateTrip?: (updated: any) => void
  onDeleteTrip?: (trip: any) => void
  onPlanNew?: () => void
}) {
  const [selected, setSelected] = useState<any>(null)

  if (selected) {
    return (
      <TripDetailScreen
        trip={selected}
        isOngoing={true}
        onBack={() => setSelected(null)}
        onDone={() => {
          const tripToFinish = selected
          setSelected(null)
          onFinish(tripToFinish)
        }}
        onUpdateTrip={updated => {
          setSelected(updated)
          onUpdateTrip?.(updated)
        }}
      />
    )
  }

  return (
    <div className="fixed inset-0 z-[200] bg-[#F8FAFF] dark:bg-slate-950 flex flex-col font-sans">
      <div className="h-[56px] bg-white dark:bg-slate-900 flex items-center justify-between gap-3 px-4 border-b border-[#E6EAF2] dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="w-8 h-8 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 rounded-full flex items-center justify-center cursor-pointer text-slate-800 dark:text-slate-100"
          >
            ←
          </button>
          <b className="text-[17px] text-slate-900 dark:text-white truncate">
            Ongoing Journey ({trips.length})
          </b>
        </div>
        {onPlanNew && (
          <button
            type="button"
            onClick={onPlanNew}
            className="px-3 py-1.5 rounded-xl bg-[#0072FF] hover:bg-[#0060D6] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Plan Trip</span>
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 max-w-3xl mx-auto w-full">
        {trips.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 rounded-[24px] p-8 text-center mt-6 text-gray-400 space-y-2.5">
            <div className="text-3xl mb-1">🧳</div>
            <div className="font-bold text-slate-800 dark:text-white">No Ongoing Journey</div>
            <div className="text-sm text-slate-500 dark:text-slate-400">
              Plan a trip with AI Trip Planner to start tracking your live journey.
            </div>
            {onPlanNew && (
              <button
                type="button"
                onClick={onPlanNew}
                className="mt-2 px-5 py-2.5 rounded-xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
              >
                Open AI Trip Planner
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {trips.map((t, idx) => {
              const totalDays =
                typeof t?.daysCount === 'number' && t.daysCount > 0
                  ? t.daysCount
                  : Array.isArray(t?.itinerary) && t.itinerary.length > 0
                    ? t.itinerary.length
                    : 1
              const doneCount = Array.isArray(t?.completedDays) ? t.completedDays.length : 0
              const pct = Math.min(100, Math.round((doneCount / Math.max(1, totalDays)) * 100))
              const tripKey = `${String(t?.id || t?.destination || t?.title || 'ongoing')}-${idx}`

              return (
                <div key={tripKey} className="flex flex-col gap-2">
                  <TripCard trip={t} onOpen={() => setSelected(t)} />
                  <div className="bg-white dark:bg-slate-900 border border-[#E6EAF2] dark:border-slate-800 rounded-2xl p-3 space-y-2.5 shadow-2xs">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                      <span>
                        Progress: {doneCount}/{totalDays} {totalDays === 1 ? 'day' : 'days'}
                      </span>
                      <span className="text-[#0072FF]">{pct}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0072FF] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onFinish(t)}
                        className="flex-1 min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Complete Journey</span>
                      </button>
                      {onDeleteTrip && (
                        <button
                          type="button"
                          onClick={() => onDeleteTrip(t)}
                          aria-label="Delete ongoing trip"
                          className="min-h-[38px] px-3 rounded-xl bg-red-50 dark:bg-red-950/35 hover:bg-red-100 dark:hover:bg-red-950/55 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
