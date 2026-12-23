import { useNavigate } from 'react-router-dom'
import { ArrowRight, ChevronLeft, Heart, MapPin } from 'lucide-react'
import AuthFrame from '../components/AuthFrame'
import TravelMateLogo from '../components/TravelMateLogo'
import { useAuth } from '../hooks/useAuth'
import { DESTINATION_COVERS } from '../lib/destinationCovers'

export default function Splash3() {
  const nav = useNavigate()
  const { user } = useAuth()

  return (
    <AuthFrame>
      <div className="relative flex-1 flex flex-col justify-between overflow-hidden select-none">
        <img
          src={DESTINATION_COVERS.defaultMountain}
          alt="Mountain and lake view"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div
          className="absolute inset-x-0 top-0 h-44 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(220,238,255,0.92) 0%, rgba(220,238,255,0.45) 60%, rgba(220,238,255,0) 100%)',
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-[55%] pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(4,12,24,0) 0%, rgba(4,12,24,0.65) 45%, rgba(4,12,24,0.94) 100%)',
          }}
        />

        {/* Top Bar */}
        <div className="relative z-10 pt-5 px-4 flex items-start justify-between">
          <button
            type="button"
            onClick={() => nav('/onboarding/2')}
            aria-label="Back"
            className="w-10 h-10 rounded-full flex items-center justify-center text-[#0A192F] hover:bg-white/40 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>

          <TravelMateLogo variant="inline" size="md" />

          <button
            type="button"
            onClick={() => nav(user ? '/trips' : '/welcome')}
            className="min-h-[40px] px-2 text-white drop-shadow text-[14px] font-medium flex items-center gap-1 cursor-pointer"
          >
            <span>Skip</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {/* Handwritten Note + 3 Polaroid Memory Cards */}
        <div className="relative z-10 px-4 pt-2 flex-1 flex flex-col justify-start">
          <div className="self-end pr-3 font-hand text-[20px] font-semibold text-[#004A99] -rotate-6 leading-[1.05] text-center mb-1">
            Hidden Gems
            <br />
            Real Stories
            <br />
            Better Together ♡
          </div>

          <div className="relative flex items-center justify-center mt-1 h-[150px]">
            {/* Mountain Trails */}
            <div className="w-[118px] bg-white p-1.5 pb-2 rounded-xl shadow-lg -rotate-[7deg] -mr-2 -mt-4 z-10">
              <div className="h-[82px] rounded-lg overflow-hidden">
                <img
                  src={DESTINATION_COVERS.ladakh}
                  alt="Mountain Trails"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                <span className="flex items-center gap-0.5 font-hand text-[11.5px] font-semibold text-[#0B1A33] truncate">
                  <MapPin className="w-2.5 h-2.5 text-[#007BFF] shrink-0 fill-[#007BFF]" />
                  <span>Mountain Trails</span>
                </span>
                <Heart className="w-3 h-3 text-slate-400 shrink-0" />
              </div>
            </div>

            {/* Island Vibes */}
            <div className="w-[120px] bg-white p-1.5 pb-2 rounded-xl shadow-xl rotate-[1deg] -mt-1 z-20">
              <div className="h-[84px] rounded-lg overflow-hidden">
                <img
                  src={DESTINATION_COVERS.goa}
                  alt="Island Vibes"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                <span className="flex items-center gap-0.5 font-hand text-[11.5px] font-semibold text-[#0B1A33] truncate">
                  <MapPin className="w-2.5 h-2.5 text-[#007BFF] shrink-0 fill-[#007BFF]" />
                  <span>Island Vibes</span>
                </span>
                <Heart className="w-3 h-3 text-slate-400 shrink-0" />
              </div>
            </div>

            {/* Cultural Spots */}
            <div className="w-[118px] bg-white p-1.5 pb-2 rounded-xl shadow-lg rotate-[8deg] -ml-2 mt-5 z-10">
              <div className="h-[82px] rounded-lg overflow-hidden">
                <img
                  src={DESTINATION_COVERS.kedarnath}
                  alt="Cultural Spots"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                <span className="flex items-center gap-0.5 font-hand text-[11.5px] font-semibold text-[#0B1A33] truncate">
                  <MapPin className="w-2.5 h-2.5 text-[#007BFF] shrink-0 fill-[#007BFF]" />
                  <span>Cultural Spots</span>
                </span>
                <Heart className="w-3 h-3 text-slate-400 shrink-0" />
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Copy, Dots, Next Button */}
        <div className="relative z-10 px-6 pb-8">
          <h1 className="text-[33px] font-extrabold leading-[1.08] tracking-tight text-white">
            Discover
            <br />
            <span className="text-[#00B4FF]">Hidden Gems</span>
          </h1>
          <p className="text-white/90 text-[14.5px] leading-snug mt-2.5 max-w-[310px]">
            Find unique places, local experiences, and travel spots beyond the usual.
          </p>

          <div className="mt-5 flex items-center justify-center gap-2">
            <button
              type="button"
              aria-label="Slide 1"
              onClick={() => nav('/onboarding/1')}
              className="w-2 h-2 rounded-full bg-white/40 cursor-pointer"
            />
            <button
              type="button"
              aria-label="Slide 2"
              onClick={() => nav('/onboarding/2')}
              className="w-2 h-2 rounded-full bg-white/40 cursor-pointer"
            />
            <span className="w-2.5 h-2.5 rounded-full bg-[#00B4FF]" />
            <span className="w-2 h-2 rounded-full bg-white/40" />
          </div>

          <button
            type="button"
            onClick={() => nav('/onboarding/4')}
            className="mt-4 w-full h-[54px] rounded-full bg-gradient-to-r from-[#00D2FF] via-[#0099FF] to-[#0066FF] hover:brightness-105 active:scale-[0.99] text-white font-semibold text-[17px] shadow-[0_8px_24px_rgba(0,136,255,0.38)] transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Next</span>
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>
      </div>
    </AuthFrame>
  )
}
