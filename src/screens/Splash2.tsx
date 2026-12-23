import { useNavigate } from 'react-router-dom'
import { ArrowRight, Camera, Compass, Heart, MapPin, Users } from 'lucide-react'
import AuthFrame from '../components/AuthFrame'
import TravelMateLogo from '../components/TravelMateLogo'
import { useAuth } from '../hooks/useAuth'
import { DESTINATION_COVERS } from '../lib/destinationCovers'

export default function Splash2() {
  const nav = useNavigate()
  const { user } = useAuth()

  return (
    <AuthFrame>
      <div className="relative flex-1 flex flex-col bg-white overflow-hidden select-none">
        {/* Top Scenic Section with Curved Wave */}
        <div className="relative h-[47%] min-h-[340px] flex flex-col justify-between overflow-hidden">
          <img
            src={DESTINATION_COVERS.swiss}
            alt="Alpine lake and mountains"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div
            className="absolute inset-x-0 top-0 h-28 pointer-events-none"
            style={{
              background:
                'linear-gradient(180deg, rgba(226,242,255,0.88) 0%, rgba(226,242,255,0.45) 60%, rgba(226,242,255,0) 100%)',
            }}
          />

          {/* Top Bar */}
          <div className="relative z-10 pt-5 px-5 flex items-start justify-between">
            <div className="-ml-2">
              <TravelMateLogo variant="inline" size="sm" />
            </div>
            <button
              type="button"
              onClick={() => nav(user ? '/trips' : '/welcome')}
              className="min-h-[40px] px-2 text-white drop-shadow text-[14px] font-medium flex items-center gap-1 cursor-pointer"
            >
              <span>Skip</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Handwritten Doodles + 3 Polaroid Cards */}
          <div className="relative z-10 flex-1 px-4 pb-8 flex flex-col justify-center">
            <div className="flex items-center justify-center gap-1.5 mb-1">
              <span className="font-hand text-[19px] font-semibold text-[#0057B8] -rotate-6 leading-none">
                Collect
                <br />
                Memories
              </span>
              <svg viewBox="0 0 80 34" className="w-16 h-7 text-[#0066CC]" fill="none" aria-hidden="true">
                <path
                  d="M4 22 C 20 30, 38 6, 30 14 C 24 20, 44 26, 62 12"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeDasharray="3 3"
                />
                <path d="M63 6 L73 10 L65 16 L66 11 Z" fill="currentColor" />
              </svg>
            </div>

            <div className="relative flex items-center justify-center h-[168px]">
              {/* Left Polaroid: Positano, Italy */}
              <div className="w-[120px] bg-white p-1.5 pb-2 rounded-xl shadow-lg -rotate-[7deg] -mr-3 -mt-6 z-10">
                <div className="relative h-[86px] rounded-lg overflow-hidden">
                  <img
                    src={DESTINATION_COVERS.amalfi}
                    alt="Positano, Italy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                  <span className="flex items-center gap-0.5 font-hand text-[12px] font-semibold text-[#0B1A33] truncate">
                    <MapPin className="w-2.5 h-2.5 text-[#007BFF] shrink-0 fill-[#007BFF]" />
                    <span>Positano, Italy</span>
                  </span>
                  <Heart className="w-3 h-3 text-slate-400 shrink-0" />
                </div>
              </div>

              {/* Center Polaroid: Swiss Alps */}
              <div className="w-[126px] bg-white p-1.5 pb-2 rounded-xl shadow-xl rotate-[1deg] mt-8 z-20">
                <div className="relative h-[92px] rounded-lg overflow-hidden">
                  <img
                    src={DESTINATION_COVERS.swiss}
                    alt="Swiss Alps"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                  <span className="flex items-center gap-0.5 font-hand text-[12px] font-semibold text-[#0B1A33] truncate">
                    <MapPin className="w-2.5 h-2.5 text-[#007BFF] shrink-0 fill-[#007BFF]" />
                    <span>Swiss Alps</span>
                  </span>
                  <Heart className="w-3 h-3 text-slate-400 shrink-0" />
                </div>
              </div>

              {/* Right Polaroid: Bali, Indonesia */}
              <div className="w-[120px] bg-white p-1.5 pb-2 rounded-xl shadow-lg rotate-[6deg] -ml-3 -mt-6 z-10">
                <div className="relative h-[86px] rounded-lg overflow-hidden">
                  <img
                    src={DESTINATION_COVERS.goa}
                    alt="Bali, Indonesia"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                  <span className="flex items-center gap-0.5 font-hand text-[12px] font-semibold text-[#0B1A33] truncate">
                    <MapPin className="w-2.5 h-2.5 text-[#007BFF] shrink-0 fill-[#007BFF]" />
                    <span>Bali, Indonesia</span>
                  </span>
                  <Heart className="w-3 h-3 text-slate-400 shrink-0" />
                </div>
              </div>

              {/* Right Handwritten Caption */}
              <div className="absolute right-2 bottom-1 font-hand text-[18px] font-semibold text-white drop-shadow -rotate-6 leading-tight pointer-events-none">
                Explore
                <br />
                Together ♡
              </div>
            </div>
          </div>

          {/* Smooth White Wave Curve */}
          <svg
            viewBox="0 0 430 44"
            preserveAspectRatio="none"
            className="absolute bottom-0 left-0 right-0 w-full h-9 z-20 pointer-events-none"
            aria-hidden="true"
          >
            <path d="M0 10 Q 130 42 290 20 Q 375 8 430 22 L 430 44 L 0 44 Z" fill="#FFFFFF" />
          </svg>
        </div>

        {/* Bottom White Section */}
        <div className="flex-1 bg-white px-6 pt-3 pb-7 flex flex-col justify-between">
          <div>
            <h1 className="text-[31px] font-extrabold leading-[1.08] tracking-tight text-[#0A192F]">
              Plan Your Trips
              <br />
              <span className="text-[#007BFF]">Like Never Before</span>
            </h1>
            <p className="text-[14px] text-[#475569] leading-snug mt-2.5">
              Create itineraries, discover hidden gems, and turn your travel dreams into real plans.
            </p>

            {/* 4 Mini Feature Columns */}
            <div className="mt-5 grid grid-cols-4 gap-2 text-center">
              <div className="flex flex-col items-center">
                <div className="w-12 h-12 rounded-2xl bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center">
                  <MapPin className="w-5 h-5" />
                </div>
                <div className="text-[11.5px] font-bold text-[#0A192F] mt-2 leading-tight">
                  Plan Trips
                </div>
                <div className="text-[9.5px] text-[#64748B] leading-tight mt-0.5">
                  Build your perfect itinerary
                </div>
              </div>

              <div className="flex flex-col items-center">
                <div className="w-12 h-12 rounded-2xl bg-[#E8F8F2] text-[#059669] flex items-center justify-center">
                  <Compass className="w-5 h-5" />
                </div>
                <div className="text-[11.5px] font-bold text-[#0A192F] mt-2 leading-tight">
                  Discover
                </div>
                <div className="text-[9.5px] text-[#64748B] leading-tight mt-0.5">
                  Find hidden gems near you
                </div>
              </div>

              <div className="flex flex-col items-center">
                <div className="w-12 h-12 rounded-2xl bg-[#FFF3E8] text-[#EA580C] flex items-center justify-center">
                  <Camera className="w-5 h-5" />
                </div>
                <div className="text-[11.5px] font-bold text-[#0A192F] mt-2 leading-tight">
                  Share
                </div>
                <div className="text-[9.5px] text-[#64748B] leading-tight mt-0.5">
                  Post your moments &amp; get inspired
                </div>
              </div>

              <div className="flex flex-col items-center">
                <div className="w-12 h-12 rounded-2xl bg-[#FCEEF3] text-[#E11D48] flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
                <div className="text-[11.5px] font-bold text-[#0A192F] mt-2 leading-tight">
                  Connect
                </div>
                <div className="text-[9.5px] text-[#64748B] leading-tight mt-0.5">
                  Be part of a global travel community
                </div>
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-center gap-2 mb-4">
              <button
                type="button"
                aria-label="Slide 1"
                onClick={() => nav('/onboarding/1')}
                className="w-2 h-2 rounded-full bg-slate-300 cursor-pointer"
              />
              <span className="w-2.5 h-2.5 rounded-full bg-[#007BFF]" />
              <span className="w-2 h-2 rounded-full bg-slate-300" />
              <span className="w-2 h-2 rounded-full bg-slate-300" />
            </div>

            <button
              type="button"
              onClick={() => nav('/onboarding/3')}
              className="w-full h-[54px] rounded-full bg-gradient-to-r from-[#00D2FF] via-[#0099FF] to-[#0066FF] hover:brightness-105 active:scale-[0.99] text-white font-semibold text-[17px] shadow-[0_8px_24px_rgba(0,136,255,0.34)] transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Next</span>
              <ArrowRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </AuthFrame>
  )
}
