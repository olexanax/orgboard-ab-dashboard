import { useEffect, useState, useSyncExternalStore } from 'react'
import { Tip } from '@/components/Tip'
import {
  applyTheme,
  getSystemTheme,
  loadTheme,
  resolveTheme,
  saveTheme,
  subscribeSystemTheme,
} from '@/utils/theme'
import type { Theme } from '@/utils/theme'

export function ThemeToggle() {
  const [saved, setSaved] = useState<Theme | null>(loadTheme)
  const system = useSyncExternalStore(subscribeSystemTheme, getSystemTheme, () => 'light' as Theme)
  const theme = resolveTheme(saved, system)

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'

  function handleClick() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    setSaved(next)
    saveTheme(next)
  }

  return (
    <Tip text={label}>
      <button type="button" className="theme-toggle" aria-label={label} onClick={handleClick}>
        <svg
          aria-hidden="true"
          focusable="false"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {theme === 'dark' ? (
            <>
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
            </>
          ) : (
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          )}
        </svg>
      </button>
    </Tip>
  )
}
