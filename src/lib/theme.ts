export type AppTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'travelmate_theme'

export function getSavedTheme(): AppTheme {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY)
    if (val === 'dark' || val === 'light') return val
  } catch {}
  return 'light'
}

export function applyTheme(theme: AppTheme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {}
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.documentElement.style.colorScheme = theme
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('travelmate_theme_changed', { detail: theme }))
  }
}

export function initTheme(): AppTheme {
  const theme = getSavedTheme()
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.documentElement.style.colorScheme = theme
  }
  return theme
}
