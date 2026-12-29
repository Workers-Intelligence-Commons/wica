// The language the person chose (ADR 0096): the one of their browser or system, unless they chose
// one in Settings, Appearance, or asked a Wicamarade for it. Wica keeps the choice for every device
// (ADR 0056), and this browser keeps a copy, for the page to take it before Wica answers.

import {
  isLanguage,
  type LanguageChoice,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useSyncExternalStore } from 'react'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { showLanguage, systemLanguage } from './i18n.ts'

const KEY = 'wica:language'
const listeners = new Set<() => void>()

export function languageChoice(): LanguageChoice {
  if (typeof localStorage === 'undefined') return 'system'
  const kept = localStorage.getItem(KEY)
  return isLanguage(kept) ? kept : 'system'
}

/** Shows the page in the language kept here, or the one of the system. */
export function applyLanguage(choice: LanguageChoice = languageChoice()): void {
  showLanguage(choice === 'system' ? systemLanguage() : choice)
}

/** Shows `choice` and keeps this browser's copy of it. */
export function keepLanguage(choice: LanguageChoice): void {
  if (choice === languageChoice()) return
  if (choice === 'system') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, choice)
  applyLanguage(choice)
  for (const tell of listeners) tell()
}

/**
 * Reads the person's choice from Wica, such as one a Wicamarade or another device just made, and
 * tells Wica the language of this device, which it writes emails and notifications in while the
 * person chose none.
 */
export async function readLanguage(client: WicaClient): Promise<void> {
  const account = await client.me()
  if (!account.ok) return
  keepLanguage(account.value.language)
  const system = systemLanguage()
  if (account.value.systemLanguage !== system) await client.setLanguage({ system })
}

const subscribe = (tell: () => void) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}

/** The language chosen, and the way to change it, which shows at once and is then kept by Wica. */
export function useLanguage(): [LanguageChoice, (choice: LanguageChoice) => void] {
  const client = useWicaClient()
  const notice = useNotice()
  const choice = useSyncExternalStore(subscribe, languageChoice, () => 'system' as const)
  return [
    choice,
    (next) => {
      const before = choice
      keepLanguage(next)
      void client.setLanguage({ language: next, system: systemLanguage() }).then((kept) => {
        if (kept.ok) return
        keepLanguage(before)
        notice({ text: describe(kept.failure), warn: true })
      })
    },
  ]
}
