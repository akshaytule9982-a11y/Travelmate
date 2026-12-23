import { useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import AuthFrame from '../components/AuthFrame'
import TravelMateLogo from '../components/TravelMateLogo'
import { useAuth } from '../hooks/useAuth'
import { DESTINATION_COVERS } from '../lib/destinationCovers'

export default function Splash1() {
  const nav = useNavigate()
  const { user } = useAuth()

  return (
    <AuthFrame>
      <div className="relative flex-1 flex flex-col justify-between overflow-hidden select-none">
        <img
          src={DESTINATION_COVERS.defaultMountain}
          alt="Traveler overlooking sunlit mountains and lake"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        {/* Bright sky wash behind top brand logo */}
        <div
          className="absolute inset-x-0 top-0 h-56 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(226,242,255,0.88) 0%, rgba(226,242,255,0.45) 55%, rgba(226,242,255,0) 100%)',
          }}
        />
        {/* Deep dark gradient scrim at bottom */}
        <div
          className="absolute inset-x-0 bottom-0 h-[55%] pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(4,12,24,0) 0%, rgba(4,12,24,0.68) 45%, rgba(4,12,24,0.94) 100%)',
          }}
        />

        {/* Top Logo */}
        <div className="relative z-10 pt-10 px-6 flex justify-center">
          <TravelMateLogo variant="stacked" size="lg" />
        </div>

        {/* Bottom Copy, Dots + Skip, CTA */}
        <div className="relative z-10 px-6 pb-8 pt-10 flex flex-col">
          <h1 className="text-[34px] font-extrabold text-white leading-[1.08] tracking-tight">
            Explore.
            <br />
            Plan. Capture. <span className="text-[#00B4FF]">Share.</span>
          </h1>
          <p className="text-white/90 text-[15px] leading-snug mt-3 max-w-[290px]">
            Turn your travel dreams into unforgettable stories.
          </p>

          <div className="mt-6 flex items-center justify-center relative">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#00B4FF]" />
              <span className="w-2 h-2 rounded-full bg-white/40" />
              <span className="w-2 h-2 rounded-full bg-white/40" />
              <span className="w-2 h-2 rounded-full bg-white/40" />
            </div>

            <button
              type="button"
              onClick={() => nav(user ? '/trips' : '/welcome')}
              className="absolute right-0 min-h-[40px] px-2 text-white/95 hover:text-white text-[14px] font-medium flex items-center gap-1 cursor-pointer"
            >
              <span>Skip</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => nav('/onboarding/2')}
            className="mt-4 w-full h-[54px] rounded-full bg-gradient-to-r from-[#00D2FF] via-[#0099FF] to-[#0066FF] hover:brightness-105 active:scale-[0.99] text-white font-semibold text-[17px] shadow-[0_8px_24px_rgba(0,136,255,0.38)] transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Get Started</span>
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>
      </div>
    </AuthFrame>
  )
}
