// src/components/PlacesVisitedTile.tsx
export function PlacesVisited({
  onOpen,
  count
}: {
  onOpen?: () => void
  count?: number
} = {}) {
  return (
    <div
      onClick={onOpen}
      className="bg-white rounded-[24px] border border-gray-100 p-5 shadow-sm cursor-pointer active:scale-[0.98] transition hover:shadow-md hover:border-emerald-100 group flex flex-col justify-between"
    >
      <div className="w-14 h-14 bg-emerald-50 rounded-2xl flex items-center justify-center text-2xl group-hover:scale-105 transition-transform">
        🚩
      </div>
      <div>
        <div className="mt-8 font-bold text-[18px] text-[#0B2D3A]">Places Visited</div>
      </div>
    </div>
  )
}

export default PlacesVisited
export { PlacesVisited as PlacesVisitedTile }
