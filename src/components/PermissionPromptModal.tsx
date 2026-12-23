import { useEffect, useState } from 'react'
import { Image as ImageIcon, MapPin, ShieldCheck, Users, X } from 'lucide-react'
import {
  resolveActivePermissionPrompt,
  subscribePermissionPrompt,
  type AppPermissionKind,
  type PermissionPromptRequest,
} from '../lib/permissions'

const PERMISSION_META: Record<
  AppPermissionKind,
  {
    title: string
    defaultReason: string
    badge: string
    Icon: typeof MapPin
    accentBg: string
    accentText: string
  }
> = {
  location: {
    title: 'Allow Location Access?',
    defaultReason:
      'TravelMate needs your location permission to show your live GPS position on trip maps, route navigation, and nearby discoveries.',
    badge: 'Location Permission',
    Icon: MapPin,
    accentBg: 'bg-sky-50 dark:bg-sky-950/50',
    accentText: 'text-[#0072FF] dark:text-sky-400',
  },
  media: {
    title: 'Allow Photos & Media Access?',
    defaultReason:
      'TravelMate needs permission to access your device photos, videos, and audio only when you choose files to upload.',
    badge: 'Media Permission',
    Icon: ImageIcon,
    accentBg: 'bg-indigo-50 dark:bg-indigo-950/50',
    accentText: 'text-indigo-600 dark:text-indigo-400',
  },
  contacts: {
    title: 'Allow Contacts Access?',
    defaultReason:
      'TravelMate needs permission to access your contacts and friends directory to find fellow travelers and invite trip buddies.',
    badge: 'Contacts Permission',
    Icon: Users,
    accentBg: 'bg-emerald-50 dark:bg-emerald-950/50',
    accentText: 'text-emerald-600 dark:text-emerald-400',
  },
}

export default function PermissionPromptModal() {
  const [request, setRequest] = useState<PermissionPromptRequest | null>(null)

  useEffect(() => {
    return subscribePermissionPrompt(setRequest)
  }, [])

  if (!request) return null

  const meta = PERMISSION_META[request.kind]
  const Icon = meta.Icon

  return (
    <div
      className="fixed inset-0 z-[1300] bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => resolveActivePermissionPrompt(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="permission-prompt-title"
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-[#E6EAF2] dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="p-5 pb-3 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl ${meta.accentBg} ${meta.accentText} flex items-center justify-center shrink-0`}
            >
              <Icon className="w-5 h-5" />
            </div>
            <div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                <ShieldCheck className="w-3 h-3 text-[#0072FF]" />
                {meta.badge}
              </span>
              <h2
                id="permission-prompt-title"
                className="text-base font-bold text-slate-900 dark:text-white leading-snug"
              >
                {meta.title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={() => resolveActivePermissionPrompt(false)}
            aria-label="Deny permission"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-4">
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {request.reason || meta.defaultReason}
          </p>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            You can change Location, Media, and Contacts permissions anytime in Settings.
          </p>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => resolveActivePermissionPrompt(false)}
              className="flex-1 h-[46px] rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            >
              Don&apos;t Allow
            </button>
            <button
              type="button"
              onClick={() => resolveActivePermissionPrompt(true)}
              className="flex-1 h-[46px] rounded-2xl bg-gradient-to-r from-[#007BFF] to-[#0099FF] hover:brightness-105 text-white text-xs sm:text-sm font-semibold shadow-sm transition cursor-pointer"
            >
              Allow Access
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
