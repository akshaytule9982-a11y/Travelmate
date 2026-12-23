import { useEffect, useRef } from 'react'
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  SwitchCamera,
  Video,
  VideoOff,
} from 'lucide-react'
import { useVideoCall } from '../contexts/VideoCallContext'

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function AvatarBadge({
  name,
  avatarUrl,
  sizeClass = 'w-24 h-24 text-2xl',
}: {
  name: string
  avatarUrl?: string
  sizeClass?: string
}) {
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'TM'

  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        referrerPolicy="no-referrer"
        className={`${sizeClass} rounded-full object-cover border-2 border-white/30 shadow-2xl`}
      />
    )
  }

  return (
    <div
      className={`${sizeClass} rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white font-extrabold flex items-center justify-center border-2 border-white/30 shadow-2xl`}
    >
      {initials}
    </div>
  )
}

export default function VideoCallModal() {
  const {
    callSession,
    localStream,
    remoteStream,
    acceptIncomingCall,
    declineIncomingCall,
    endCall,
    toggleMute,
    toggleCamera,
    switchCamera,
    retryMediaPermissions,
  } = useVideoCall()

  const remoteVideoRef = useRef<HTMLVideoElement | null>(null)
  const localVideoRef = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream || null
    }
  }, [remoteStream, callSession?.status])

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream || null
    }
  }, [localStream, callSession?.isCameraOff, callSession?.status])

  if (!callSession) return null

  const { peer, mode, status, durationSec, isMuted, isCameraOff, facingMode, errorMessage, hasRemoteVideo } =
    callSession

  // 1. Incoming Call Banner / Modal
  if (status === 'incoming') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Incoming ${mode} call from ${peer.fullName}`}
        className="fixed inset-0 z-[1100] bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-4"
      >
        <div className="w-full max-w-sm rounded-3xl bg-slate-900 border border-white/15 p-6 text-white shadow-2xl space-y-6 text-center">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0072FF]/20 border border-[#0099FF]/40 text-xs font-bold text-[#7CC4FF]">
            {mode === 'video' ? <Video className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
            <span>Incoming {mode === 'video' ? 'Video' : 'Voice'} Call</span>
          </div>

          <div className="relative mx-auto w-28 h-28 flex items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-[#0072FF]/30 animate-ping" />
            <AvatarBadge name={peer.fullName} avatarUrl={peer.avatarUrl} sizeClass="relative w-24 h-24 text-2xl" />
          </div>

          <div className="space-y-1">
            <h2 className="text-xl font-extrabold tracking-tight">{peer.fullName}</h2>
            <p className="text-sm text-slate-300">@{peer.username}</p>
          </div>

          <div className="flex items-center justify-center gap-4 pt-2">
            <button
              type="button"
              onClick={() => void declineIncomingCall()}
              className="flex flex-col items-center gap-1.5 cursor-pointer group"
              aria-label="Decline call"
            >
              <span className="w-14 h-14 rounded-full bg-rose-600 group-hover:bg-rose-500 text-white flex items-center justify-center shadow-lg transition-colors">
                <PhoneOff className="w-6 h-6" />
              </span>
              <span className="text-xs font-semibold text-slate-300">Decline</span>
            </button>

            {mode === 'video' && (
              <button
                type="button"
                onClick={() => void acceptIncomingCall('audio')}
                className="flex flex-col items-center gap-1.5 cursor-pointer group"
                aria-label="Answer with voice only"
              >
                <span className="w-14 h-14 rounded-full bg-white/15 group-hover:bg-white/25 text-white flex items-center justify-center border border-white/20 transition-colors">
                  <Phone className="w-5 h-5" />
                </span>
                <span className="text-xs font-semibold text-slate-300">Audio</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void acceptIncomingCall(mode)}
              className="flex flex-col items-center gap-1.5 cursor-pointer group"
              aria-label="Answer call"
            >
              <span className="w-14 h-14 rounded-full bg-emerald-500 group-hover:bg-emerald-400 text-white flex items-center justify-center shadow-lg shadow-emerald-500/30 transition-colors">
                {mode === 'video' ? <Video className="w-6 h-6" /> : <Phone className="w-6 h-6" />}
              </span>
              <span className="text-xs font-semibold text-emerald-300">Answer</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  // 2. Active / Outgoing Call Stage (keep dark surface strictly black in both themes)
  const statusLabel =
    status === 'connected'
      ? formatDuration(durationSec)
      : status === 'connecting'
      ? 'Connecting...'
      : status === 'ringing_remote'
      ? 'Ringing...'
      : 'Calling...'

  const hasLocalVideo = Boolean(
    localStream && localStream.getVideoTracks().some((t) => t.enabled && t.readyState === 'live')
  ) && !isCameraOff

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${mode} call with ${peer.fullName}`}
      className="fixed inset-0 z-[1100] bg-black dark:bg-black text-white flex flex-col justify-between select-none"
    >
      {/* Remote Video Background */}
      <video
        ref={remoteVideoRef}
        autoPlay
        playsInline
        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
          hasRemoteVideo ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Fallback Scenic Dark Backdrop + Avatar while ringing / voice-only */}
      {!hasRemoteVideo && (
        <div className="absolute inset-0 bg-gradient-to-b from-slate-900 via-slate-950 to-black dark:to-black flex flex-col items-center justify-center px-6 text-center">
          <div className="relative w-32 h-32 flex items-center justify-center mb-5">
            {status !== 'connected' && (
              <span className="absolute inset-0 rounded-full bg-[#0072FF]/25 animate-ping" />
            )}
            <AvatarBadge
              name={peer.fullName}
              avatarUrl={peer.avatarUrl}
              sizeClass="relative w-28 h-28 text-3xl"
            />
          </div>
          <h2 className="text-2xl font-extrabold tracking-tight">{peer.fullName}</h2>
          <p className="text-sm text-slate-300 mt-1">@{peer.username}</p>
          <div className="mt-3 px-3.5 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-bold tracking-wide tabular-nums text-blue-200">
            {statusLabel}
          </div>
        </div>
      )}

      {/* Subtle gradient scrims for crisp readability */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/75 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 to-transparent" />

      {/* Top Bar + PiP Self-View */}
      <div className="relative z-10 flex items-start justify-between p-4 sm:p-6 gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/12 backdrop-blur-md text-[11px] font-semibold text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Peer-to-Peer Encrypted</span>
          </div>
          {hasRemoteVideo && (
            <div className="pt-1">
              <div className="text-lg font-extrabold leading-tight drop-shadow">{peer.fullName}</div>
              <div className="text-xs font-bold text-slate-200 tabular-nums drop-shadow">
                {statusLabel}
              </div>
            </div>
          )}
        </div>

        {/* Local Picture-in-Picture Preview */}
        {hasLocalVideo && (
          <div className="w-28 h-40 sm:w-32 sm:h-48 rounded-2xl overflow-hidden bg-slate-900 border-2 border-white/30 shadow-2xl shrink-0">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
            />
          </div>
        )}
      </div>

      {/* Center Inline Media/Connection Notice */}
      <div className="relative z-10 px-4 flex justify-center">
        {errorMessage && (
          <div className="max-w-md w-full rounded-2xl bg-slate-900/90 backdrop-blur-md border border-amber-400/40 px-4 py-3 text-center space-y-2 shadow-xl">
            <p className="text-xs text-amber-200 font-medium">{errorMessage}</p>
            <button
              type="button"
              onClick={() => void retryMediaPermissions()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Camera &amp; Mic</span>
            </button>
          </div>
        )}
      </div>

      {/* Bottom Glass Control Dock */}
      <div className="relative z-10 px-4 pb-8 sm:pb-10 flex justify-center">
        <div className="inline-flex items-center gap-3 sm:gap-4 px-5 py-3.5 rounded-3xl bg-white/12 backdrop-blur-xl border border-white/20 shadow-2xl">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            className={`w-13 h-13 min-w-[52px] min-h-[52px] rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              isMuted
                ? 'bg-white text-slate-900'
                : 'bg-white/15 hover:bg-white/25 text-white'
            }`}
          >
            {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => void toggleCamera()}
            aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
            className={`w-13 h-13 min-w-[52px] min-h-[52px] rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              isCameraOff
                ? 'bg-white text-slate-900'
                : 'bg-white/15 hover:bg-white/25 text-white'
            }`}
          >
            {isCameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
          </button>

          {!isCameraOff && (
            <button
              type="button"
              onClick={() => void switchCamera()}
              aria-label="Flip camera"
              className="w-13 h-13 min-w-[52px] min-h-[52px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <SwitchCamera className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => void endCall('ended')}
            aria-label="End call"
            className="h-[52px] px-6 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm inline-flex items-center gap-2 shadow-lg shadow-rose-600/30 transition-colors cursor-pointer"
          >
            <PhoneOff className="w-5 h-5" />
            <span className="hidden sm:inline">End</span>
          </button>
        </div>
      </div>
    </div>
  )
}
