export default function BottomNav({ active, setActive }: { active: string, setActive: (t: string) => void }) {
  return (
    <div className="fixed bottom-0 left-0 right-0 h-[68px] bg-white dark:bg-slate-900 border-t border-gray-100 dark:border-slate-800 z-40 flex items-center transition-colors duration-200">
      <div className="w-full flex justify-around items-center px-1">
        <button onClick={() => setActive('home')} className="flex flex-col items-center gap-[2px] w-[64px] cursor-pointer">
          <span className="text-[24px] leading-none">🏠</span>
          <span className={`text-[12px] ${active === 'home' ? 'text-[#0A84FF] font-bold' : 'text-[#8E8E93] font-medium'}`}>Home</span>
        </button>
        <button onClick={() => setActive('reels')} className="flex flex-col items-center gap-[2px] w-[64px] cursor-pointer">
          <span className="text-[24px]">🎬</span>
          <span className={`text-[12px] ${active === 'reels' ? 'text-[#0A84FF] font-bold' : 'text-[#8E8E93]'}`}>Reels</span>
        </button>
        <button onClick={() => setActive('create')} className="flex flex-col items-center w-[64px] -mt-5 cursor-pointer">
          <div className="w-[56px] h-[56px] rounded-full bg-[#0A84FF] flex items-center justify-center shadow-[0_6px_16px_rgba(10,132,255,0.4)] hover:brightness-105 active:scale-95 transition-all">
            <span className="text-white text-[26px] font-light">+</span>
          </div>
        </button>
        <button onClick={() => setActive('trips')} className="flex flex-col items-center gap-[2px] w-[64px] cursor-pointer">
          <span className="text-[24px]">✈️</span>
          <span className={`text-[12px] ${active === 'trips' ? 'text-[#0A84FF] font-bold' : 'text-[#8E8E93]'}`}>Trips</span>
        </button>
        <button onClick={() => setActive('profile')} className="flex flex-col items-center gap-[2px] w-[64px] cursor-pointer">
          <span className="text-[24px]">👤</span>
          <span className={`text-[12px] ${active === 'profile' ? 'text-[#0A84FF] font-bold' : 'text-[#8E8E93]'}`}>Profile</span>
        </button>
      </div>
    </div>
  )
}
