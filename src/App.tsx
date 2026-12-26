// App.tsx
import React, { useEffect } from 'react'
import { BrowserRouter, Routes, Route, useNavigate, useLocation } from 'react-router-dom'
import TravelAI from './components/TravelAI'
import BottomNav from './components/BottomNav'
import SetupCredentialsModal from './components/SetupCredentialsModal'
import PermissionPromptModal from './components/PermissionPromptModal'
import EmailVerificationBanner from './components/EmailVerificationBanner'
import Home from './pages/Home'
import Reels from './pages/Reels'
import Trips from './pages/Trips'
import ProfilePhase4 from './pages/ProfilePhase4'

import CreateOptions from './screens/CreateOptions'
import CreatePost from './screens/CreatePost'
import ReelsDetail from './screens/ReelsDetail'
import Notifications from './screens/Notifications'
import SearchScreen from './screens/SearchScreen'
import MessagesPage from './screens/MessagesPage'
import TripDetail from './screens/TripDetail'
import StoryPage from './screens/StoryPage'
import CreateStoryPage from './screens/CreateStoryPage'
import FollowListPage from './screens/FollowListPage'
import UserProfilePage from './screens/UserProfilePage'
import AIPlanner from './screens/AIPlanner'
import TravelMateGlobe from './screens/TravelMateGlobe'
import Settings from './screens/Settings'
import Splash1 from './screens/Splash1'
import Splash2 from './screens/Splash2'
import Splash3 from './screens/Splash3'
import Splash4 from './screens/Splash4'
import WelcomeAuth from './screens/WelcomeAuth'
import Login from './screens/Login'
import AdminModerationDashboard from './screens/AdminModerationDashboard'
import { initTheme } from './lib/theme'
import { AuthProvider } from './contexts/AuthContext'
import { VideoCallProvider } from './contexts/VideoCallContext'
import VideoCallModal from './components/VideoCallModal'
import { useAuth } from './hooks/useAuth'

function AppContent() {
  const nav = useNavigate()
  const loc = useLocation()
  const { user, loading, isGuest, hasEnteredApp } = useAuth()

  useEffect(() => {
    initTheme()
  }, [])

  // Listen for switch
  useEffect(() => {
    const handler = () => {
      localStorage.setItem('active_tab', 'trips')
      nav('/trips')
    }
    window.addEventListener('switch_to_trips', handler)
    return () => window.removeEventListener('switch_to_trips', handler)
  }, [nav])

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFF] dark:bg-slate-950 flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-[#0072FF] border-t-transparent animate-spin" />
      </div>
    )
  }

  if ((!user && !isGuest) || !hasEnteredApp) {
    return (
      <Routes>
        <Route path="/splash" element={<Splash1 />} />
        <Route path="/onboarding/1" element={<Splash1 />} />
        <Route path="/onboarding/2" element={<Splash2 />} />
        <Route path="/onboarding/3" element={<Splash3 />} />
        <Route path="/onboarding/4" element={<Splash4 />} />
        <Route path="/welcome" element={<WelcomeAuth />} />
        <Route path="/login" element={<Login />} />
        <Route path="/admin/moderation" element={<AdminModerationDashboard />} />
        <Route path="*" element={<Splash1 />} />
      </Routes>
    )
  }

  const isAuthRoute =
    loc.pathname === '/login' ||
    loc.pathname === '/welcome' ||
    loc.pathname === '/splash' ||
    loc.pathname.startsWith('/onboarding')

  const isFullScreenRoute =
    isAuthRoute ||
    loc.pathname.startsWith('/stories') ||
    loc.pathname.startsWith('/messages') ||
    loc.pathname.startsWith('/notifications') ||
    loc.pathname.startsWith('/search') ||
    loc.pathname.startsWith('/profile/connections') ||
    loc.pathname.startsWith('/admin') ||
    /^\/user\/[^/]+\/connections/.test(loc.pathname)

  const getActiveTab = () => {
    if (
      loc.pathname === '/home' ||
      loc.pathname.startsWith('/user/') ||
      loc.pathname.startsWith('/messages')
    ) {
      return 'home'
    }
    if (loc.pathname.startsWith('/reels')) return 'reels'
    if (loc.pathname.startsWith('/create')) return 'create'
    if (loc.pathname.startsWith('/profile') || loc.pathname === '/settings') return 'profile'
    return 'trips'
  }

  const handleSetActive = (tabId: string) => {
    localStorage.setItem('active_tab', tabId)
    if (tabId === 'home') nav('/home')
    else if (tabId === 'reels') nav('/reels')
    else if (tabId === 'create') nav('/create')
    else if (tabId === 'trips') nav('/trips')
    else if (tabId === 'profile') nav('/profile')
    else if (tabId === 'travelai') {
      window.dispatchEvent(new Event('open_travelai'))
    }
  }

  return (
    <div className="relative min-h-screen bg-white dark:bg-slate-950 transition-colors duration-200">
      <EmailVerificationBanner />
      {/* Your pages */}
      <div className={isFullScreenRoute ? '' : 'pb-[80px]'}>
        {/* Your router here */}
        <Routes>
          <Route path="/" element={<Trips />} />
          <Route path="/trips" element={<Trips />} />
          <Route path="/home" element={<Home />} />
          <Route path="/stories" element={<StoryPage />} />
          <Route path="/stories/create" element={<CreateStoryPage />} />
          <Route path="/stories/:groupId" element={<StoryPage />} />
          <Route path="/reels" element={<Reels />} />
          <Route path="/reels/:id" element={<ReelsDetail />} />
          <Route path="/create" element={<CreateOptions />} />
          <Route path="/create/post" element={<CreatePost />} />
          <Route path="/profile" element={<ProfilePhase4 />} />
          <Route path="/profile/connections" element={<FollowListPage />} />
          <Route path="/profile/connections/:tab" element={<FollowListPage />} />
          <Route path="/user/:userId" element={<UserProfilePage />} />
          <Route path="/user/:userId/connections" element={<FollowListPage />} />
          <Route path="/user/:userId/connections/:tab" element={<FollowListPage />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/trip/:id" element={<TripDetail />} />
          <Route path="/trip/:id/:tab" element={<TripDetail />} />
          <Route path="/planner" element={<AIPlanner />} />
          <Route path="/travel-globe" element={<TravelMateGlobe />} />
          <Route path="/explore" element={<TravelMateGlobe />} />
          <Route path="/globe" element={<TravelMateGlobe />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/search" element={<SearchScreen />} />
          <Route path="/messages" element={<MessagesPage />} />
          <Route path="/messages/:chatId" element={<MessagesPage />} />
          <Route path="/splash" element={<Splash1 />} />
          <Route path="/onboarding/1" element={<Splash1 />} />
          <Route path="/onboarding/2" element={<Splash2 />} />
          <Route path="/onboarding/3" element={<Splash3 />} />
          <Route path="/onboarding/4" element={<Splash4 />} />
          <Route path="/welcome" element={<WelcomeAuth />} />
          <Route path="/login" element={<Login />} />
          <Route path="/admin/moderation" element={<AdminModerationDashboard />} />
          <Route path="*" element={<Trips />} />
        </Routes>
      </div>

      {/* Bottom Nav — z-30 */}
      {!isFullScreenRoute && <BottomNav active={getActiveTab()} setActive={handleSetActive} />}

      {/* TravelAI — floating at z-[999], modal at z-[1000] */}
      {!isFullScreenRoute && <TravelAI />}

      {/* Post-Google Sign-In Username & Password Setup Modal */}
      {!isFullScreenRoute && <SetupCredentialsModal />}

      {/* Explicit Device Permission Prompt Modal (Location / Media / Contacts) */}
      <PermissionPromptModal />

      {/* Global Incoming & Active WebRTC Video/Voice Call Overlay */}
      <VideoCallModal />
    </div>
  )
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected render error' }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8FAFF] flex flex-col items-center justify-center p-6 text-center font-sans">
          <div className="max-w-sm bg-white border border-[#E6EAF2] rounded-2xl p-6 shadow-sm space-y-3">
            <h2 className="text-base font-bold text-[#1A1D29]">Something went wrong</h2>
            <p className="text-xs text-slate-500">{this.state.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 rounded-xl bg-[#0072FF] text-white text-xs font-bold cursor-pointer"
            >
              Reload View
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <VideoCallProvider>
          <BrowserRouter>
            <AppContent />
          </BrowserRouter>
        </VideoCallProvider>
      </AuthProvider>
    </AppErrorBoundary>
  )
}
