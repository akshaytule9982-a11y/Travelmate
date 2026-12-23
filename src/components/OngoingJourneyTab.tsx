export default function OngoingJourneyTab({
  trips,
  onFinish
}: {
  trips: any[]
  onFinish: (t: any) => void
}) {
  if (trips.length === 0) {
    return (
      <div className="mx-4 bg-white border rounded-[20px] p-6 text-center">
        <div className="text-3xl">🧳</div>
        <div className="font-bold mt-2">No Ongoing Journey</div>
        <div className="text-sm text-gray-400 mt-1">Plan a trip with AI Trip Planner to start</div>
      </div>
    )
  }

  return (
    <div className="px-4 space-y-3">
      {trips.map(t => (
        <div key={t.id} className="bg-white border rounded-[20px] p-4">
          <div className="flex justify-between">
            <div>
              <div className="font-bold text-[17px]">{t.destination}</div>
              <div className="text-sm text-gray-400">
                {t.startDate}
                {t.endDate ? ` → ${t.endDate}` : ''}
                {t.mode ? ` • ${t.mode}` : ''}
              </div>
            </div>
            <div className="text-right">
              <div className="font-bold">
                {typeof (t.totalCost ?? t.totalBudget) === 'number'
                  ? `₹${(t.totalCost ?? t.totalBudget).toLocaleString('en-IN')}`
                  : t.totalCost || t.totalBudget}
              </div>
              <div className="text-xs text-blue-600">
                {t.totalDistance || (typeof t.totalDistanceKm === 'number' ? `${t.totalDistanceKm} km` : '')}
              </div>
            </div>
          </div>
          <button
            onClick={() => onFinish(t)}
            className="w-full mt-3 bg-black text-white rounded-full py-3 text-sm font-bold cursor-pointer"
          >
            Finish Journey → Move to Completed
          </button>
        </div>
      ))}
    </div>
  )
}
