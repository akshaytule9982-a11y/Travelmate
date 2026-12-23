import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, ChevronLeft, Eye, EyeOff, Loader2, Lock, Smartphone, User } from 'lucide-react'
import AuthFrame from '../components/AuthFrame'
import TravelMateLogo from '../components/TravelMateLogo'
import { useAuth } from '../hooks/useAuth'
import { DESTINATION_COVERS } from '../lib/destinationCovers'

const PHONE_REGEX = /^\+?[0-9\s\-()]{7,18}$/

export default function Login() {
  const nav = useNavigate()
  const {
    signInWithEmail,
    sendPasswordReset,
    sendPhoneOtp,
    confirmPhoneOtp,
    signingIn,
    authError,
    authNotice,
    clearAuthError,
  } = useAuth()

  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [otpSent, setOtpSent] = useState(false)
  const [otpCode, setOtpCode] = useState('')

  const handleIdentifierChange = (value: string) => {
    setIdentifier(value)
    if (otpSent) {
      setOtpSent(false)
      setOtpCode('')
    }
    if (authError || authNotice) {
      clearAuthError()
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = identifier.trim()
    const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)
    const isPhone = !looksLikeEmail && !trimmed.startsWith('@') && PHONE_REGEX.test(trimmed)

    if (isPhone) {
      if (!otpSent) {
        const ok = await sendPhoneOtp(trimmed, 'login-recaptcha-container')
        if (ok) setOtpSent(true)
      } else {
        const ok = await confirmPhoneOtp(otpCode)
        if (ok) {
          nav('/trips', { replace: true })
        }
      }
      return
    }

    const ok = await signInWithEmail(trimmed, password)
    if (ok) {
      nav('/trips', { replace: true })
    }
  }

  const handleForgotPassword = async () => {
    await sendPasswordReset(identifier)
  }

  return (
    <AuthFrame>
      <div className="relative flex-1 flex flex-col bg-white overflow-hidden select-none">
        {/* Top Scenic Backdrop */}
        <div className="relative h-[48%] min-h-[340px] flex flex-col justify-between overflow-hidden">
          <img
            src={DESTINATION_COVERS.defaultMountain}
            alt="Traveler overlooking sunlit mountain peaks and lake"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />

          {/* Bright Sky Wash */}
          <div
            className="absolute inset-x-0 top-0 h-44 pointer-events-none"
            style={{
              background:
                'linear-gradient(180deg, rgba(226,242,255,0.92) 0%, rgba(226,242,255,0.5) 55%, rgba(226,242,255,0) 100%)',
            }}
          />

          {/* Top Bar: Back Button & Centered Logo */}
          <div className="relative z-10 pt-5 px-4 flex items-start justify-between">
            <button
              type="button"
              onClick={() => {
                clearAuthError()
                nav('/welcome')
              }}
              aria-label="Back"
              className="w-10 h-10 rounded-full flex items-center justify-center text-[#0A192F] hover:bg-white/40 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>

            <div className="pt-2">
              <TravelMateLogo variant="inline" size="md" />
            </div>

            <div className="w-10" />
          </div>

          {/* Left & Right Handwritten Notes */}
          <div className="relative z-10 px-4 pb-16 flex items-start justify-between pointer-events-none">
            <div className="font-hand text-[19px] font-semibold text-[#0A2540] -rotate-6 leading-[1.02]">
              Good
              <br />
              Travelers
              <br />
              Brighter
              <br />
              <span className="inline-flex items-center gap-1">
                <span>World</span>
                <span className="text-[16px]">♡</span>
              </span>
              <svg viewBox="0 0 80 10" className="w-16 h-2 text-[#0A2540] -mt-0.5" fill="none" aria-hidden="true">
                <path d="M2 7 Q 40 2 76 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </div>

            <div className="font-hand text-[18px] font-semibold text-[#0A2540] rotate-6 leading-[1.02] text-center pr-1">
              Explore
              <br />
              More
              <br />
              Together
              <div className="flex items-center justify-end gap-1 -mt-0.5">
                <svg viewBox="0 0 54 8" className="w-11 h-2 text-[#0A2540]" fill="none" aria-hidden="true">
                  <path d="M2 5 Q 27 2 52 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
                <span className="text-[15px]">♡</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom White Rounded-Top Sheet */}
        <div className="relative z-20 -mt-8 flex-1 bg-white rounded-t-[32px] px-6 pt-7 pb-8 shadow-[0_-12px_36px_rgba(0,0,0,0.14)] flex flex-col justify-between">
          <div>
            <h1 className="text-[31px] font-extrabold tracking-tight leading-none">
              <span className="text-[#0A192F]">Welcome </span>
              <span className="text-[#0088FF]">Back</span>
            </h1>
            <p className="text-[14.5px] text-[#64748B] mt-2">
              Log in to continue your journey.
            </p>

            {authError && (
              <div className="mt-3 rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
                {authError}
              </div>
            )}
            {authNotice && (
              <div className="mt-3 rounded-2xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-700">
                {authNotice}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
              {/* Email / Username / Phone Input */}
              <div className="bg-[#F3F5F8] rounded-2xl h-[52px] px-4 flex items-center gap-3">
                <User className="w-[18px] h-[18px] text-[#0055CC] shrink-0" />
                <span className="w-px h-5 bg-slate-200 shrink-0" />
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => handleIdentifierChange(e.target.value)}
                  placeholder="Email address / Username / Phone number"
                  disabled={signingIn}
                  className="w-full bg-transparent text-[13.5px] text-[#0A192F] placeholder:text-slate-400 focus:outline-none"
                  required
                />
              </div>

              {/* Password OR OTP Code Input */}
              {!otpSent ? (
                <div className="bg-[#F3F5F8] rounded-2xl h-[52px] px-4 flex items-center gap-3">
                  <Lock className="w-[18px] h-[18px] text-[#0055CC] shrink-0" />
                  <span className="w-px h-5 bg-slate-200 shrink-0" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    disabled={signingIn}
                    className="w-full bg-transparent text-[13.5px] text-[#0A192F] placeholder:text-slate-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="text-slate-500 hover:text-slate-700 shrink-0 cursor-pointer"
                  >
                    {showPassword ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  </button>
                </div>
              ) : (
                <div className="bg-[#F3F5F8] rounded-2xl h-[52px] px-4 flex items-center gap-3">
                  <Smartphone className="w-[18px] h-[18px] text-[#0055CC] shrink-0" />
                  <span className="w-px h-5 bg-slate-200 shrink-0" />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="Enter 6-digit OTP code"
                    disabled={signingIn}
                    className="w-full bg-transparent text-[13.5px] text-[#0A192F] placeholder:text-slate-400 focus:outline-none"
                    required
                  />
                </div>
              )}

              <div id="login-recaptcha-container" />

              <div className="flex justify-end">
                {otpSent ? (
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => void sendPhoneOtp(identifier.trim(), 'login-recaptcha-container')}
                    className="text-[13px] font-semibold text-[#007BFF] hover:underline cursor-pointer disabled:opacity-60"
                  >
                    Resend code
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={handleForgotPassword}
                    className="text-[13px] font-semibold text-[#007BFF] hover:underline cursor-pointer disabled:opacity-60"
                  >
                    Forgot Password?
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={signingIn}
                className="w-full h-[54px] rounded-full bg-gradient-to-r from-[#007BFF] via-[#0099FF] to-[#00D2FF] hover:brightness-105 active:scale-[0.99] text-white font-semibold text-[16px] shadow-[0_8px_24px_rgba(0,136,255,0.34)] transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {signingIn ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <>
                    <span>{otpSent ? 'Verify & Log In' : 'Log In'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          </div>

          <div className="pt-4 text-center text-[13.5px] text-[#64748B]">
            Don&apos;t have an account?{' '}
            <button
              type="button"
              onClick={() => {
                clearAuthError()
                nav('/welcome')
              }}
              className="text-[#007BFF] font-semibold hover:underline cursor-pointer"
            >
              Sign Up
            </button>
          </div>
        </div>
      </div>
    </AuthFrame>
  )
}
