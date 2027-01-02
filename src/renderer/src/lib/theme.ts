export type Theme = 'dark' | 'light'
/** What the user picked; "system" follows the OS. */
export type ThemePreference = Theme | 'system'

const STORAGE_KEY = 'postly-theme'
const osTheme = window.matchMedia?.('(prefers-color-scheme: light)')

export function storedThemePreference(): ThemePreference {
  const stored = localStorage.getItem(STORAGE_KEY)
  return stored === 'light' || stored === 'system' ? stored : 'dark'
}

export function resolveTheme(preference: ThemePreference): Theme {
  if (preference !== 'system') return preference
  return osTheme?.matches ? 'light' : 'dark'
}

/** Puts the theme on the page and on native parts of the window, and returns it. */
export function applyTheme(preference: ThemePreference): Theme {
  const theme = resolveTheme(preference)
  document.documentElement.classList.toggle('light', theme === 'light')
  // With "system" the window reports the theme of the OS again, which the listener below picks up
  window.api.window.setTheme(preference)
  return theme
}

export function saveThemePreference(preference: ThemePreference): void {
  localStorage.setItem(STORAGE_KEY, preference)
}

export function onOsThemeChange(listener: () => void): void {
  osTheme?.addEventListener('change', listener)
}
