import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const rawUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim()
const rawPublishableKey = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim()

function isValidHttpsUrl(value: string): boolean {
  if (!value) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:'
  } catch {
    return false
  }
}

// Defense-in-depth: never initialize a browser client with a secret/service-role key.
function isSafeBrowserKey(value: string): boolean {
  if (!value) return false
  if (value.startsWith('sb_secret_')) return false
  return true
}

const resolvedUrl = isValidHttpsUrl(rawUrl) ? rawUrl.replace(/\/+$/, '') : null
const resolvedPublishableKey = isSafeBrowserKey(rawPublishableKey) ? rawPublishableKey : null

export const supabase: SupabaseClient | null =
  resolvedUrl && resolvedPublishableKey
    ? createClient(resolvedUrl, resolvedPublishableKey)
    : null

export function isSupabaseConfigured(): boolean {
  return supabase !== null
}

export function getSupabaseUrl(): string | null {
  return resolvedUrl
}
