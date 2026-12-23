import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AtSign, Eye, EyeOff, Loader2, Lock, Mail, Smartphone, User, X } from 'lucide-react'
import AuthFrame from '../components/AuthFrame'
import TravelMateLogo from '../components/TravelMateLogo'
import { useAuth } from '../hooks/useAuth'
import { DESTINATION_COVERS } from '../lib/destinationCovers'

type ModalMode = null | 'phone' | 'email'

export default function WelcomeAuth() {
  const nav = useNavigate()
  const {
    signInWithGoogle,
    signUpWithEmail,
    sendPhoneOtp,
    confirmPhoneOtp,
    signingIn,
    authError,
    authNotice,
    clearAuthError,
  } = useAuth()

  const [modalMode, setModalMode] = useState<ModalMode>(null)

  // Phone OTP state
  const [phoneFullName, setPhoneFullName] = useState('')
  const [phoneUsername, setPhoneUsername] = useState('')
  const [phoneUsernameTouched, setPhoneUsernameTouched] = useState(false)
  const [phoneInput, setPhoneInput] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [otpCode, setOtpCode] = useState('')

  // Email Sign-Up state
  const [fullName, setFullName] = useState('')
  const [usernameInput, setUsernameInput] = useState('')
  const [usernameTouched, setUsernameTouched] = useState(false)
  const [emailInput, setEmailInput] = useState('')
  const [passwordInput, setPasswordInput] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  const suggestHandle = (name: string) =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9_.-]+/g, '')
      .slice(0, 32)

  const openModal = (mode: Exclude<ModalMode, null>) => {
    clearAuthError()
    setOtpSent(false)
    setOtpCode('')
    setModalMode(mode)
  }

  const closeModal = () => {
    clearAuthError()
    setModalMode(null)
  }

  const handleGoogle = async () => {
    clearAuthError()
    const ok = await signInWithGoogle()
    if (ok) {
      nav('/trips', { replace: true })
    }
  }

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!otpSent) {
      const ok = await sendPhoneOtp(phoneInput, 'welcome-recaptcha-container')
      if (ok) setOtpSent(true)
    } else {
      const ok = await confirmPhoneOtp(otpCode, {
        fullName: phoneFullName.trim() || undefined,
        username: phoneUsername.trim() || undefined,
      })
      if (ok) {
        nav('/trips', { replace: true })
      }
    }
  }

  const handleEmailSignUp = async (e: React.FormEvent) => {
    e.preventDefault()
    const ok = await signUpWithEmail(fullName, emailInput, passwordInput, usernameInput)
    if (ok) {
      nav('/trips', { replace: true })
    }
  }

  return (
    <AuthFrame>
      <div className="relative flex-1 flex flex-col justify-between overflow-hidden select-none">
        {/* Background Scenic Photo */}
        <img
          src={DESTINATION_COVERS.defaultMountain}
          alt="Traveler overlooking sunlit mountain lake"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />

        {/* Top Sky Wash */}
        <div
          className="absolute inset-x-0 top-0 h-56 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(226,242,255,0.9) 0%, rgba(226,242,255,0.45) 55%, rgba(226,242,255,0) 100%)',
          }}
        />

        {/* Bottom Dark Navy Scrim */}
        <div
          className="absolute inset-x-0 bottom-0 h-[58%] pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(4,16,36,0) 0%, rgba(4,16,36,0.78) 38%, rgba(4,19,44,0.96) 100%)',
          }}
        />

        {/* Subtle Bottom-Left & Bottom-Right Dotted Flight Paths */}
        <svg
          viewBox="0 0 110 70"
          className="absolute left-3 bottom-3 w-24 h-16 text-white/25 pointer-events-none"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 24 C 16 42, 46 32, 84 62"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
          <circle cx="11" cy="18" r="5" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="11" cy="18" r="1.8" fill="currentColor" />
        </svg>
        <svg
          viewBox="0 0 120 90"
          className="absolute right-2 bottom-4 w-28 h-20 text-white/25 pointer-events-none"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 82 C 30 50, 56 64, 70 36 C 78 20, 88 18, 96 16"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
          <path d="M95 8 L108 13 L98 22 L99 15 Z" fill="currentColor" />
        </svg>

        {/* Top Logo + Right-Side Handwritten Note */}
        <div className="relative z-10 pt-10 px-6 flex flex-col items-center">
          <TravelMateLogo variant="inline" size="lg" />

          <div className="self-end mt-5 mr-1 font-hand text-[22px] font-semibold text-[#0A3566] -rotate-12 leading-[1.05] text-center">
            Same Planet
            <br />
            Different
            <br />
            <span className="inline-flex items-center gap-1">
              <span>Stories</span>
              <span className="text-[18px]">♡</span>
            </span>
            <svg viewBox="0 0 90 10" className="w-20 h-2.5 mx-auto -mt-0.5 text-[#0A3566]" fill="none" aria-hidden="true">
              <path d="M4 7 Q 45 2 86 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </div>
        </div>

        {/* Bottom Welcome Copy & Auth Actions */}
        <div className="relative z-10 px-6 pb-8 pt-6">
          <div className="mb-5">
            <h1 className="text-[28px] font-extrabold text-white leading-[1.05] tracking-tight">
              Welcome to
            </h1>
            <div className="text-[36px] font-extrabold text-[#0099FF] leading-[1.06] tracking-tight">
              TravelMate
            </div>
            <p className="text-[14.5px] text-white/90 mt-1.5">
              Plan. Explore. Share. Repeat.
            </p>
          </div>

          {!modalMode && authError && (
            <div className="mb-3 rounded-2xl bg-red-500/20 border border-red-300/40 px-3.5 py-2 text-xs text-red-100">
              {authError}
            </div>
          )}

          <div className="space-y-3">
            {/* Continue with Google */}
            <button
              type="button"
              disabled={signingIn}
              onClick={handleGoogle}
              className="w-full h-[52px] px-5 rounded-full bg-white hover:bg-slate-50 active:scale-[0.99] text-[#0A192F] font-semibold text-[15px] flex items-center shadow-lg transition cursor-pointer disabled:opacity-60"
            >
              <span className="w-8 flex items-center justify-center shrink-0">
                {signingIn && !modalMode ? (
                  <Loader2 className="w-5 h-5 animate-spin text-[#007BFF]" />
                ) : (
                  <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                )}
              </span>
              <span className="h-5 w-px bg-slate-200 mx-3 shrink-0" />
              <span className="flex-1 text-center pr-6">Continue with Google</span>
            </button>

            {/* Continue with Phone */}
            <button
              type="button"
              disabled={signingIn}
              onClick={() => openModal('phone')}
              className="w-full h-[52px] px-5 rounded-full bg-white hover:bg-slate-50 active:scale-[0.99] text-[#0A192F] font-semibold text-[15px] flex items-center shadow-lg transition cursor-pointer disabled:opacity-60"
            >
              <span className="w-8 flex items-center justify-center shrink-0 text-[#0A192F]">
                <Smartphone className="w-5 h-5" />
              </span>
              <span className="h-5 w-px bg-slate-200 mx-3 shrink-0" />
              <span className="flex-1 text-center pr-6">Continue with Phone</span>
            </button>

            {/* or divider */}
            <div className="flex items-center gap-3 py-0.5">
              <div className="h-px flex-1 bg-white/25" />
              <span className="text-[13px] font-medium text-white/80">or</span>
              <div className="h-px flex-1 bg-white/25" />
            </div>

            {/* Continue with Email */}
            <button
              type="button"
              disabled={signingIn}
              onClick={() => openModal('email')}
              className="w-full h-[50px] px-5 rounded-full border border-white/65 bg-[#04132C]/55 hover:bg-[#04132C]/80 active:scale-[0.99] text-white font-semibold text-[15px] flex items-center justify-center gap-2.5 transition cursor-pointer disabled:opacity-60"
            >
              <Mail className="w-4 h-4 shrink-0" />
              <span>Continue with Email</span>
            </button>
          </div>

          <div className="mt-5 text-center text-[13.5px] text-white/80">
            Already have an account?{' '}
            <button
              type="button"
              onClick={() => {
                clearAuthError()
                nav('/login')
              }}
              className="text-[#0099FF] font-semibold hover:underline cursor-pointer"
            >
              Log In
            </button>
          </div>
        </div>

        {/* In-Frame Auth Modal for Phone / Email Sign-Up */}
        {modalMode && (
          <div className="absolute inset-0 z-30 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
            <div className="w-full bg-white rounded-3xl p-6 shadow-2xl text-[#0A192F]">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-bold">
                  {modalMode === 'phone' ? 'Continue with Phone' : 'Create Account'}
                </h2>
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Close"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {authError && (
                <div className="mb-3 rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
                  {authError}
                </div>
              )}
              {authNotice && (
                <div className="mb-3 rounded-2xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-700">
                  {authNotice}
                </div>
              )}

              {modalMode === 'phone' ? (
                <form onSubmit={handlePhoneSubmit} className="space-y-3">
                  <div className="bg-[#F3F5F8] rounded-2xl h-[50px] px-4 flex items-center gap-3">
                    <User className="w-4 h-4 text-[#0055CC] shrink-0" />
                    <input
                      type="text"
                      value={phoneFullName}
                      onChange={(e) => {
                        const val = e.target.value
                        setPhoneFullName(val)
                        if (!phoneUsernameTouched) {
                          setPhoneUsername(suggestHandle(val))
                        }
                      }}
                      placeholder="Full Name"
                      disabled={otpSent || signingIn}
                      className="w-full bg-transparent text-sm text-[#0A192F] placeholder:text-slate-400 focus:outline-none"
                      required
                    />
                  </div>

                  <div className="bg-[#F3F5F8] rounded-2xl h-[50px] px-4 flex items-center gap-3">
                    <AtSign className="w-4 h-4 text-[#0055CC] shrink-0" />
                    <input
                      type="text"
                      value={phoneUsername}
                      onChange={(e) => {
                        setPhoneUsernameTouched(true)
                        setPhoneUsername(e.target.value.replace(/\s+/g, ''))
                      }}
                      placeholder="Choose username (e.g. aarav_travels)"
                      disabled={otpSent || signingIn}
                      className="w-full bg-transparent text-sm text-[#0A192F] placeholder:text-slate-400 focus:outline-none"
                      required
                    />
                  </div>

                  <div className="bg-[#F3F5F8] rounded-2xl h-[50px] px-4 flex items-center gap-3">
                    <Smartphone className="w-4 h-4 text-[#0055CC] shrink-0" />
                    <input
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="+91 98765 43210"
                      disabled={otpSent || signingIn}
                      className="w-full bg-transparent text-sm text-[#0A192F] placeholder:text-slate-400 focus:outline-none"
                      required
                    />
                  </div>

                  {otpSent && (
                    <div className="bg-[#F3F5F8] rounded-2xl h-[50px] px-4 flex items-center gap-3">
                      <Lock className="w-4 h-4 text-[#0055CC] shrink-0" />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value)}
                        placeholder="Enter 6-digit verification code"
                        disabled={signingIn}
                        className="w-full bg-transparent text-sm text-[#0A192F] placeholder:text-slate-400 focus:outline-none"
                        required
                      />
                    </div>
                  )}

                  <div id="welcome-recaptcha-container" />

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full h-[50px] rounded-full bg-gradient-to-r from-[#007BFF] via-[#0099FF] to-[#00D2FF] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {signingIn && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{otpSent ? 'Verify & Continue' : 'Send Code'}</span>
                  </button>

                  {otpSent && (
                    <div className="flex items-center justify-between pt-1 text-xs">
                      <button
                        type="button"
                        disabled={signingIn}
                        onClick={() => {
                          clearAuthError()
                          setOtpSent(false)
                          setOtpCode('')
                        }}
                        className="text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        Change number
                      </button>
                      <button
                        type="button"
                        disabled={signingIn}
                        onClick={() => void sendPhoneOtp(phoneInput, 'welcome-recaptcha-container')}
                        className="text-[#007BFF] font-semibold hover:underline cursor-pointer"
                      >
                        Resend code
                      </button>
                    </div>
                  )}
                </form>
              ) : (
                <form onSubmit={handleEmailSignUp} className="space-y-3">
                  <div className="bg-[#F3F5F8] rounded-2xl h-[50px] px-4 flex items-center gap-3">
                    <User className="w-4 h-4 text-[#0055CC] shrink-0" />
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => {
                        const val = e.target.value
                        setFullName(val)
                        if (!usernameTouched) {
                          setUsernameInput(suggestHandle(val))
                        }
                      }}
                      placeholder="Full Name"
                      disabled={signingIn}
                      className="w-full bg-transparent text-sm text-[#0A192F] placeholder:text-slate-400 focus:outline-none"
                      required
                    />
                  </div>

                  <div className="bg-[#F3F5F8] rounded-2xl h-[50px] px-4 flex items-center gap-3">
                    <AtSign className="w-4 h-4 text-[#0055CC] shrink-0" />
                    <input
                      type="text"
                      value={usernameInput}
                      onChange={(e) => {
                        setUsernameTouched(true)
                        setUsernameInput(e.target.value.replace(/\s+/g, ''))
                      }}
                      placeholder="Username (saved for login)"
                      disabled={signingIn}
                      className="w-full bg-transparent text-sm text-[#0A192F] placeholder:text-slate-400 focus:outline-none"
                      required
                    />
                  </div>

                  <div className="bg-[#F3F5F8] rounded-2xl h-[50px] px-4 flex items-center gap-3">
                    <Mail className="w-4 h-4 text-[#0055CC] shrink-0" />
                    <input
                      type="email"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="Email address"
                      disabled={signingIn}
                      className="w-full bg-transparent text-sm text-[#0A192F] placeholder:text-slate-400 focus:outline-none"
                      required
                    />
                  </div>

                  <div className="bg-[#F3F5F8] rounded-2xl h-[50px] px-4 flex items-center gap-3">
                    <Lock className="w-4 h-4 text-[#0055CC] shrink-0" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="Password (6+ characters)"
                      disabled={signingIn}
                      className="w-full bg-transparent text-sm text-[#0A192F] placeholder:text-slate-400 focus:outline-none"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full h-[50px] rounded-full bg-gradient-to-r from-[#007BFF] via-[#0099FF] to-[#00D2FF] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {signingIn && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Create Account</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </AuthFrame>
  )
}
