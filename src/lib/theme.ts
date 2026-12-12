export type Theme = 'light' | 'dark'

const THEME_KEY = 'ab-dashboard:v1:theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

export function parseTheme(raw: unknown): Theme | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const theme = (raw as { theme?: unknown }).theme
  return theme === 'light' || theme === 'dark' ? theme : null
}

export function loadTheme(): Theme | null {
  try {
    const text = localStorage.getItem(THEME_KEY)
    if (text === null) return null
    return parseTheme(JSON.parse(text))
  } catch {
    return null
  }
}

export function saveTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, JSON.stringify({ theme }))
  } catch {
    // Storage may be blocked or full; the choice then lasts for this session only.
  }
}

export function resolveTheme(saved: Theme | null, system: Theme): Theme {
  return saved ?? system
}

export function getSystemTheme(): Theme {
  try {
    if (typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches) {
      return 'dark'
    }
  } catch {
    // Fall through to light when the media query cannot be read.
  }
  return 'light'
}

export function subscribeSystemTheme(onChange: () => void): () => void {
  try {
    if (typeof window.matchMedia === 'function') {
      const query = window.matchMedia(DARK_QUERY)
      if (typeof query.addEventListener === 'function') {
        query.addEventListener('change', onChange)
        return () => query.removeEventListener('change', onChange)
      }
    }
  } catch {
    // No live updates when the media query is unavailable.
  }
  return () => {}
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
}
