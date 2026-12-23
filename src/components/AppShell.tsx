import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import TravelAI from './TravelAI'
export default function AppShell() {
  const nav = useNavigate()
  const loc = useLocation()

  // Only Splash, onboarding and auth screens are fullscreen without bottom tabs
  const isSplashOrAuth =
    loc.pathname === '/splash' ||
    loc.pathname.startsWith('/onboarding') ||
    loc.pathname === '/welcome' ||
    loc.pathname === '/login';

  if (isSplashOrAuth) {
    return <Outlet />;
  }

  const tabs = [
    { path: '/home', icon: '🏠', label: 'Home' },
    { path: '/reels', icon: '🎬', label: 'Reels' },
    { path: '/create', icon: '+', label: 'Create', fab: true },
    { path: '/trips', icon: '✈️', label: 'Trips' },
    { path: '/profile', icon: '👤', label: 'Profile' },
  ];

  const isGlobePage =
    loc.pathname === '/travel-globe' ||
    loc.pathname === '/explore' ||
    loc.pathname === '/globe' ||
    loc.pathname === '/globe-overview' ||
    loc.pathname === '/polarsteps-map';

  return (
    <div className={`min-h-screen ${isGlobePage ? 'bg-[#020617]' : 'bg-[#F8FAFF] pb-[72px]'}`}>
      <Outlet />
      <TravelAI />
      {/* Universal 5 Tabs: Home, Reels, Create, Trips, Profile */}
      <div
        className={`fixed bottom-0 left-0 right-0 h-[72px] flex justify-around items-center z-50 px-2 transition-colors ${
          isGlobePage
            ? 'bg-[#020617]/90 backdrop-blur-xl border-t border-white/10 shadow-[0_-10px_30px_rgba(0,0,0,0.6)]'
            : 'bg-white border-t border-[#E6EAF2] shadow-lg'
        }`}
      >
        {tabs.map((t) => {
          const isActive =
            t.path === '/trips'
              ? isGlobePage || loc.pathname === '/trips'
              : loc.pathname === t.path || (t.path !== '/' && loc.pathname.startsWith(t.path));

          return (
            <button
              key={t.path}
              onClick={() => nav(t.path)}
              className={
                t.fab
                  ? 'w-14 h-14 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white text-2xl -mt-6 shadow-lg flex items-center justify-center hover:scale-105 active:scale-95 transition-transform'
                  : `flex flex-col items-center text-[10px] transition-colors ${
                      isActive
                        ? isGlobePage
                          ? 'text-cyan-400 font-bold'
                          : 'text-[#0072FF] font-bold'
                        : isGlobePage
                        ? 'text-white/60 hover:text-white'
                        : 'text-[#8B93A5] hover:text-[#1A1D29]'
                    }`
              }
            >
              <span className="text-xl leading-none">{t.icon}</span>
              {!t.fab && <span className="mt-1 font-medium">{t.label}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
