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
        <span aria-hidden="true">{theme === 'dark' ? '☀︎' : '☾︎'}</span>
      </button>
    </Tip>
  )
}
