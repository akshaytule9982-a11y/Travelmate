// src/components/OfflineMapsTile.tsx
export function OfflineMaps({
  onOpen
}: {
  onOpen?: () => void
} = {}) {
  return (
    <div
      onClick={onOpen}
      className="bg-white rounded-[24px] border border-gray-100 p-5 shadow-sm cursor-pointer active:scale-[0.98] transition hover:shadow-md hover:border-slate-200 group flex flex-col justify-between"
    >
      <div className="w-14 h-14 bg-slate-50 rounded-2xl flex items-center justify-center text-2xl group-hover:scale-105 transition-transform">
        🗺️
      </div>
      <div>
        <div className="mt-8 font-bold text-[18px] text-[#0B2D3A]">Offline Maps</div>
      </div>
    </div>
  )
}

export default OfflineMaps
export { OfflineMaps as OfflineMapsTile }
