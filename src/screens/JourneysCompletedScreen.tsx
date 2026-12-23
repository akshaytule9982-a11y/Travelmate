import PlacesVisited from '../components/PlacesVisited'

export default function JourneysCompletedScreen({
  onBack,
  onPostTrip,
}: {
  onBack: () => void
  onPostTrip?: (trip: any) => void
}) {
  return (
    <div className="fixed inset-0 z-[200] bg-white dark:bg-slate-950 flex flex-col font-sans">
      <div className="h-[56px] flex items-center gap-3 px-4 border-b border-[#E6EAF2] dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={onBack}
          className="w-8 h-8 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 rounded-full flex items-center justify-center cursor-pointer text-slate-800 dark:text-slate-100"
        >
          ←
        </button>
        <b className="text-[17px] text-slate-900 dark:text-white">Journeys Completed</b>
      </div>
      <div className="flex-1 overflow-y-auto pt-4">
        <PlacesVisited onPostTrip={onPostTrip} />
      </div>
    </div>
  )
}
