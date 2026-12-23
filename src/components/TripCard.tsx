// components/TripCard.tsx - Shared card for Kedarnath, Dubai, and all journeys
import { getAccurateTripDistanceKm } from '../lib/geoDistance'
import { resolveTripBudgetInr } from '../lib/tripBudget'
import { DESTINATION_COVERS, resolveTripCoverImage } from '../lib/destinationCovers'

const FALLBACK_TRIP_IMG = DESTINATION_COVERS.defaultMountain

export default function TripCard({ trip, onOpen }: { trip: any; onOpen: () => void }) {
  const img = trip.image || trip.coverImage || resolveTripCoverImage(trip)

  const daysCount =
    typeof trip.daysCount === 'number'
      ? trip.daysCount
      : typeof trip.days === 'number'
        ? trip.days
        : Array.isArray(trip.itinerary)
          ? trip.itinerary.length
          : Array.isArray(trip.days)
            ? trip.days.length
            : 1

  const statusLower = String(trip.status || '').toLowerCase()
  const isCompleted = statusLower === 'completed' || statusLower === 'complete'
  const isOngoing = !isCompleted
  const statusBadgeText =
    statusLower === 'planning'
      ? 'Planning'
      : statusLower === 'upcoming'
        ? 'Upcoming'
        : isCompleted
          ? 'Complete ✓'
          : 'Ongoing'
  const flag = trip.flag || '🇮🇳'
  const heading = trip.origin
    ? trip.destination || trip.name || trip.title
    : trip.title || trip.destination || trip.name
  const subRoute =
    trip.routeSummary ||
    trip.route ||
    (trip.origin ? `${trip.origin} → ${trip.destination}` : trip.destination)

  const costNum = resolveTripBudgetInr(trip)
  const budgetNum = costNum

  const distNum = getAccurateTripDistanceKm(trip)

  const detailSummary =
    trip.description ||
    `${trip.origin || 'Start'} → ${trip.destination} • ${distNum.toLocaleString('en-IN')} km • Budget ₹${budgetNum.toLocaleString('en-IN')} • ${trip.mode || 'Car'} • ${
      trip.localCurrency && trip.localCurrency !== 'INR'
        ? `${trip.localCurrencySymbol || ''} ${trip.localCurrency}`
        : 'Pure Domestic INR (₹)'
    }`

  return (
    <div
      onClick={onOpen}
      className="bg-white rounded-[24px] overflow-hidden border border-[#E6EAF2] shadow-sm hover:shadow-md transition-shadow flex flex-col cursor-pointer"
    >
      <div className="relative h-[190px] bg-slate-100 shrink-0">
        <img
          src={img}
          alt={heading}
          onError={e => {
            const target = e.currentTarget
            if (target.src !== FALLBACK_TRIP_IMG) target.src = FALLBACK_TRIP_IMG
          }}
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
        <div className="absolute top-3 left-3 bg-white/95 backdrop-blur-xs rounded-full px-3 py-1 text-xs sm:text-sm font-bold text-slate-900 shadow-xs">
          {flag} {daysCount} Days
        </div>
        <div
          className={`absolute top-3 right-3 text-white rounded-full px-3 py-1 text-xs sm:text-sm font-bold shadow-xs ${
            isOngoing ? 'bg-orange-500' : 'bg-green-500'
          }`}
        >
          {statusBadgeText}
        </div>
        <div className="absolute bottom-3 left-4 right-4">
          <div className="text-white text-[20px] font-bold leading-tight truncate drop-shadow-xs">
            {heading}
          </div>
          <div className="text-white/85 text-xs sm:text-sm truncate mt-0.5 drop-shadow-xs">
            {subRoute}
          </div>
        </div>
      </div>

      <div className="p-4 flex-1 flex flex-col justify-between">
        <div className="flex justify-between items-center">
          <span className="text-gray-500 text-sm font-medium">Budget:</span>
          <span className="text-blue-600 font-bold text-[17px]">
            ₹{costNum.toLocaleString('en-IN')}
          </span>
        </div>
        <div className="text-xs sm:text-sm text-gray-500 mt-2 line-clamp-2 min-h-[2.5rem]">
          {detailSummary}
        </div>
      </div>

      <div className="flex justify-between items-center px-4 py-3 border-t border-slate-100 mt-auto">
        <span
          className={`text-sm font-bold ${
            isOngoing ? 'text-orange-500' : 'text-green-600'
          }`}
        >
          {isOngoing ? 'Ongoing Journey' : 'Journey Completed'}
        </span>
        <span className="text-blue-600 text-sm font-bold">View Details →</span>
      </div>
    </div>
  )
}
