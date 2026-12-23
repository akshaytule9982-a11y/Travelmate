import { useNavigate } from 'react-router-dom'
import { ArrowRight, Award, Camera, Compass, Heart, MapPin, Users } from 'lucide-react'
import AuthFrame from '../components/AuthFrame'
import TravelMateLogo from '../components/TravelMateLogo'
import { useAuth } from '../hooks/useAuth'
import { DESTINATION_COVERS } from '../lib/destinationCovers'

const FEATURE_CARDS = [
  {
    title: 'Share',
    desc: 'Your photos & videos with the world.',
    Icon: Camera,
    bg: 'bg-[#6366F1]',
  },
  {
    title: 'Plan',
    desc: 'Create perfect itineraries for your trips.',
    Icon: MapPin,
    bg: 'bg-[#16A34A]',
  },
  {
    title: 'Discover',
    desc: 'Find hidden gems & local experiences.',
    Icon: Compass,
    bg: 'bg-[#F59E0B]',
  },
  {
    title: 'Connect',
    desc: 'Meet fellow explorers & travel communities.',
    Icon: Users,
    bg: 'bg-[#EC4899]',
  },
  {
    title: 'Earn Badges',
    desc: 'Complete trips, collect memories, show your journey.',
    Icon: Award,
    bg: 'bg-[#0284C7]',
  },
]

export default function Splash4() {
  const nav = useNavigate()
  const { user } = useAuth()

  return (
    <AuthFrame>
      <div className="relative flex-1 flex flex-col justify-between overflow-hidden select-none">
        <img
          src={DESTINATION_COVERS.defaultMountain}
          alt="Mountain landscape at golden hour"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div
          className="absolute inset-x-0 top-0 h-[56%] pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(226,242,255,0.92) 0%, rgba(226,242,255,0.68) 65%, rgba(226,242,255,0) 100%)',
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-[40%] pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(4,12,24,0) 0%, rgba(4,12,24,0.75) 65%, rgba(4,12,24,0.92) 100%)',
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

        {/* Middle Content Split */}
        <div className="relative z-10 px-4 pt-2 flex-1 flex flex-col justify-between">
          {/* Headline + Handwritten Explore Share Create Repeat */}
          <div className="flex items-start justify-between gap-2">
            <div className="max-w-[58%]">
              <h1 className="text-[26px] font-extrabold leading-[1.08] tracking-tight text-[#0A192F]">
                More Than Just
                <br />
                <span className="text-[#007BFF] relative inline-block">
                  Travel
                  <svg
                    viewBox="0 0 90 10"
                    className="w-full h-2 text-[#007BFF] -mt-0.5"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path d="M2 6 Q 45 2 88 5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                  </svg>
                </span>
              </h1>
              <p className="text-[12.5px] text-[#334155] leading-snug mt-1.5">
                It&apos;s your story, your moments, your world.
              </p>
            </div>

            <div className="font-hand text-[19px] font-semibold text-[#0055B8] -rotate-6 leading-[1.05] text-center pr-2 pt-1">
              Explore
              <br />
              Share
              <br />
              Create
              <br />
              Repeat ♡
            </div>
          </div>

          {/* Lower Half: Left Polaroids + Right 5 Stacked Frosted Cards */}
          <div className="flex items-end justify-between gap-2.5 mt-2">
            {/* Left Polaroid Cluster + Bottom-left quote */}
            <div className="w-[46%] flex flex-col justify-between pb-3">
              <div className="relative flex items-center h-[118px] mb-12">
                <div className="w-[74px] bg-white p-1 pb-1.5 rounded-lg shadow-md -rotate-[8deg] -mr-2 z-10">
                  <img
                    src={DESTINATION_COVERS.kedarnath}
                    alt="Spiritual Vibes"
                    referrerPolicy="no-referrer"
                    className="w-full h-[52px] rounded object-cover"
                  />
                  <div className="font-hand text-[8.5px] font-semibold text-[#0B1A33] mt-0.5 flex items-center justify-between">
                    <span className="truncate">Spiritual Vibes</span>
                    <Heart className="w-2 h-2 text-slate-400 shrink-0" />
                  </div>
                </div>
                <div className="w-[82px] bg-white p-1 pb-1.5 rounded-lg shadow-lg rotate-[1deg] -mt-3 z-20">
                  <img
                    src={DESTINATION_COVERS.swiss}
                    alt="New Memories"
                    referrerPolicy="no-referrer"
                    className="w-full h-[58px] rounded object-cover"
                  />
                  <div className="font-hand text-[9px] font-semibold text-[#0B1A33] mt-0.5 flex items-center justify-between">
                    <span className="truncate">New Memories</span>
                    <Heart className="w-2 h-2 text-slate-400 shrink-0" />
                  </div>
                </div>
                <div className="w-[70px] bg-white p-1 pb-1.5 rounded-lg shadow-md rotate-[8deg] -ml-2 mt-2 z-10">
                  <img
                    src={DESTINATION_COVERS.goa}
                    alt="Good Vibes"
                    referrerPolicy="no-referrer"
                    className="w-full h-[48px] rounded object-cover"
                  />
                  <div className="font-hand text-[8.5px] font-semibold text-[#0B1A33] mt-0.5 flex items-center justify-between">
                    <span className="truncate">Good Vibes</span>
                    <Heart className="w-2 h-2 text-slate-400 shrink-0" />
                  </div>
                </div>
              </div>

              <div className="font-hand text-[17px] font-semibold text-white drop-shadow -rotate-6 leading-tight pl-1">
                Your next adventure
                <br />
                is just a tap away... ♡
              </div>
            </div>

            {/* Right 5 Frosted Feature Cards */}
            <div className="w-[54%] space-y-2 pb-1">
              {FEATURE_CARDS.map(({ title, desc, Icon, bg }) => (
                <div
                  key={title}
                  className="rounded-2xl bg-white/92 backdrop-blur-md px-2.5 py-2 shadow-sm flex items-center gap-2"
                >
                  <div className={`w-8 h-8 rounded-full ${bg} text-white flex items-center justify-center shrink-0`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11.5px] font-bold text-[#0A192F] leading-tight">
                      {title}
                    </div>
                    <div className="text-[9.5px] text-[#475569] leading-tight line-clamp-2">
                      {desc}
                    </div>
                  </div>
                  <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom Dots + Start Exploring */}
        <div className="relative z-10 px-6 pb-8 pt-3">
          <div className="flex items-center justify-center gap-2">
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
            <button
              type="button"
              aria-label="Slide 3"
              onClick={() => nav('/onboarding/3')}
              className="w-2 h-2 rounded-full bg-white/40 cursor-pointer"
            />
            <span className="w-2.5 h-2.5 rounded-full bg-[#00B4FF]" />
          </div>

          <button
            type="button"
            onClick={() => nav(user ? '/trips' : '/welcome')}
            className="mt-4 w-full h-[54px] rounded-full bg-gradient-to-r from-[#00D2FF] via-[#0099FF] to-[#0066FF] hover:brightness-105 active:scale-[0.99] text-white font-semibold text-[17px] shadow-[0_8px_24px_rgba(0,136,255,0.38)] transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Start Exploring</span>
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>
      </div>
    </AuthFrame>
  )
}
