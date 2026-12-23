// src/components/AITripPlannerTile.tsx
export default function AITripPlannerTile({ onOpen }: { onOpen: () => void }) {
  return (
    <div onClick={onOpen} className="bg-white rounded-[24px] border p-5 shadow-sm cursor-pointer">
      <div className="w-14 h-14 bg-[#FFF7D6] rounded-2xl flex items-center justify-center text-2xl">✨</div>
      <div className="mt-8 font-bold text-[18px]">AI Trip Planner</div>
      <div className="text-xs text-gray-400 mt-1">Plan with TravelAI</div>
    </div>
  )
}
