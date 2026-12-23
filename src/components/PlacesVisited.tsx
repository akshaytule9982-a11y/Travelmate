import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Share2, Trash2 } from 'lucide-react'
import TripDetailScreen from './TripDetailScreen'
import TripCard from './TripCard'
import {
  loadUnifiedFeaturedCompletedTrips,
  loadUnifiedUserCompletedTrips,
} from '../lib/tripStorage'
import { deleteUserTrip } from '../lib/profileStats'
import { useAuth } from '../hooks/useAuth'

export default function PlacesVisited({
  onPostTrip,
}: {
  onPostTrip?: (trip: any) => void
}) {
  const nav = useNavigate()
  const { user } = useAuth()
  const uid = user?.uid || user?.id || 'guest'
  const [selectedCompletedTrip, setSelectedCompletedTrip] = useState<any>(null)
  const [userCompletedTrips, setUserCompletedTrips] = useState<any[]>(() =>
    loadUnifiedUserCompletedTrips(uid)
  )
  const [featuredCompletedTrips, setFeaturedCompletedTrips] = useState<any[]>(() =>
    loadUnifiedFeaturedCompletedTrips(uid)
  )

  const refreshTrips = () => {
    setUserCompletedTrips(loadUnifiedUserCompletedTrips(uid))
    setFeaturedCompletedTrips(loadUnifiedFeaturedCompletedTrips(uid))
  }

  useEffect(() => {
    refreshTrips()
    window.addEventListener('travelmate_trips_updated', refreshTrips)
    window.addEventListener('storage', refreshTrips)
    return () => {
      window.removeEventListener('travelmate_trips_updated', refreshTrips)
      window.removeEventListener('storage', refreshTrips)
    }
  }, [uid])

  const handleDeleteCompleted = async (trip: any) => {
    await deleteUserTrip(uid, trip)
    refreshTrips()
  }

  if (selectedCompletedTrip) {
    return (
      <TripDetailScreen
        trip={selectedCompletedTrip}
        isOngoing={false}
        onBack={() => setSelectedCompletedTrip(null)}
      />
    )
  }

  return (
    <div className="px-4 pb-10 space-y-6 max-w-4xl mx-auto">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-base text-[#1A1D29] dark:text-white">
            Your Completed Journeys ({userCompletedTrips.length})
          </h3>
        </div>

        {userCompletedTrips.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#E6EAF2] dark:border-slate-800 bg-[#F8FAFF] dark:bg-slate-900/50 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Finish an Ongoing Journey and it will appear here, with the option to post photos or a reel.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {userCompletedTrips.map((trip, idx) => (
              <div
                key={`${String(trip?.id || trip?.destination || trip?.title || 'completed')}-${idx}`}
                className="flex flex-col gap-2"
              >
                <TripCard
                  trip={{ ...trip, status: 'Completed' }}
                  onOpen={() => setSelectedCompletedTrip({ ...trip, status: 'Completed' })}
                />
                <div className="flex items-center gap-2">
                  {onPostTrip && (
                    <button
                      type="button"
                      onClick={() => onPostTrip(trip)}
                      className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#0072FF] hover:bg-[#0060D6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share Journey</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDeleteCompleted(trip)}
                    aria-label="Delete completed trip"
                    className="min-h-[38px] px-3 rounded-xl bg-red-50 dark:bg-red-950/35 hover:bg-red-100 text-red-600 dark:text-red-400 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {featuredCompletedTrips.length > 0 && (
        <div className="space-y-3">
          <h3 className="font-bold text-base text-[#1A1D29] dark:text-white">
            Featured Completed Journeys ({featuredCompletedTrips.length})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {featuredCompletedTrips.map((trip, idx) => (
              <div
                key={`${String(trip?.id || trip?.destination || trip?.title || 'featured')}-${idx}`}
                className="flex flex-col gap-2"
              >
                <TripCard
                  trip={{ ...trip, status: 'Completed' }}
                  onOpen={() => nav(`/trip/${trip.id}`)}
                />
                {onPostTrip && (
                  <button
                    type="button"
                    onClick={() => onPostTrip(trip)}
                    className="min-h-[36px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#0072FF]" />
                    <span>Share as Post / Reel</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
