// The theme: the system's, unless the person chose light or dark in Settings, Appearance, which this
// browser keeps. The design system's tokens switch on `data-theme` of the page's root.

import { useState } from 'react'

export type ThemeChoice = 'system' | 'light' | 'dark'

const KEY = 'wica:theme'

export function themeChoice(): ThemeChoice {
  if (typeof localStorage === 'undefined') return 'system'
  const kept = localStorage.getItem(KEY)
  return kept === 'light' || kept === 'dark' ? kept : 'system'
}

/** Sets the theme on the page, from the choice kept or the one given. */
export function applyTheme(choice: ThemeChoice = themeChoice()) {
  if (typeof document === 'undefined') return
  if (choice === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = choice
}

/** The theme chosen, and the way to change it, kept in this browser. */
export function useTheme(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const [choice, setChoice] = useState(themeChoice)
  return [
    choice,
    (next) => {
      if (next === 'system') localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, next)
      applyTheme(next)
      setChoice(next)
    },
  ]
}
