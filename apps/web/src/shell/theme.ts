// The theme: the system's, unless the person chose light or dark in Settings, Appearance, or asked a
// Wicamarade for it. Wica keeps the choice, so every device of the person shows it (ADR 0056); this
// browser keeps a copy, for the page to take it before Wica answers. The design system's tokens
// switch on `data-theme` of the page's root.

import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useSyncExternalStore } from 'react'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'

export type ThemeChoice = 'system' | 'light' | 'dark'

const KEY = 'wica:theme'
/** Set once the theme of `KEY` is a copy of the one Wica keeps, rather than the only one. */
const COPIED = 'wica:theme-copied'
const listeners = new Set<() => void>()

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

/** Shows `choice` and keeps this browser's copy of it. */
export function keepTheme(choice: ThemeChoice) {
  if (choice === themeChoice()) return
  if (choice === 'system') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, choice)
  applyTheme(choice)
  for (const tell of listeners) tell()
}

/**
 * Reads the person's choice from Wica, such as one a Wicamarade or another device just made. A
 * choice made when only this browser kept it goes to Wica once, unless Wica already has one.
 */
export async function readTheme(client: WicaClient): Promise<void> {
  const account = await client.me()
  if (!account.ok) return
  const own = themeChoice()
  const before = localStorage.getItem(COPIED) === null
  if (account.value.theme === null && before && own !== 'system') {
    if ((await client.setTheme(own)).ok) localStorage.setItem(COPIED, 'true')
    return
  }
  localStorage.setItem(COPIED, 'true')
  keepTheme(account.value.theme ?? 'system')
}

const subscribe = (tell: () => void) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}

/** The theme chosen, and the way to change it, which shows at once and is then kept by Wica. */
export function useTheme(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const client = useWicaClient()
  const notice = useNotice()
  const choice = useSyncExternalStore(subscribe, themeChoice, () => 'system' as const)
  return [
    choice,
    (next) => {
      const before = choice
      keepTheme(next)
      void client.setTheme(next).then((kept) => {
        if (kept.ok) return localStorage.setItem(COPIED, 'true')
        keepTheme(before)
        notice({ text: describe(kept.failure), warn: true })
      })
    },
  ]
}
