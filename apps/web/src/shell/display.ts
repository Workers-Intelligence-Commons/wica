// How Wica looks and speaks for the person: its theme, the size of its text and its language, chosen in Settings, Appearance,
// or asked of a Wicamarade, and the view a room's side opens on. Wica keeps the first three, so every
// device of the person shows them (ADR 0056), and this browser keeps a copy, for the page to take
// before Wica answers. The view is this browser's alone.

import {
  type AccountView,
  LANGUAGE_CHOICES,
  type LanguageChoice,
  type TextSize,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useSyncExternalStore } from 'react'
import { describe } from '../failures.ts'
import { showLanguage, systemLanguage } from '../language/i18n.ts'
import { useNotice } from '../notices.tsx'
import { TEXT_SIZE } from '../ui/letters.ts'

export type ThemeChoice = 'system' | 'light' | 'dark'

/** One thing the person chooses, what it is until then, and how the page and Wica take it. */
type Preference<V extends string> = {
  readonly key: string
  readonly values: readonly V[]
  readonly usual: V
  readonly show: (choice: V, page: HTMLElement) => void
  readonly read: (account: AccountView) => V | null
  readonly send: (client: WicaClient, choice: V) => ReturnType<WicaClient['setTheme']>
}

/** The system's theme, unless the person chose light or dark: the tokens switch on `data-theme`. */
export const THEME: Preference<ThemeChoice> = {
  key: 'wica:theme',
  values: ['system', 'light', 'dark'],
  usual: 'system',
  show: (choice, page) => {
    if (choice === 'system') delete page.dataset['theme']
    else page.dataset['theme'] = choice
  },
  read: ({ theme }) => theme,
  send: (client, choice) => client.setTheme(choice),
}

/** How many times its usual size the text is drawn at. */
const TIMES: Readonly<Record<TextSize, number>> = {
  usual: 1,
  large: 1.15,
  larger: 1.3,
  largest: 1.5,
}

/** The size of the text of the whole interface, which `ui/letters.ts` gives to every text. */
export const SIZE: Preference<TextSize> = {
  key: 'wica:text-size',
  values: ['usual', 'large', 'larger', 'largest'],
  usual: 'usual',
  show: (choice, page) => {
    if (choice === 'usual') page.style.removeProperty(TEXT_SIZE)
    else page.style.setProperty(TEXT_SIZE, `${TIMES[choice]}`)
  },
  read: ({ textSize }) => textSize,
  send: (client, choice) => client.setTextSize(choice),
}

/** The language of the browser or the system, unless the person chose one (ADR 0098). */
export const LANGUAGE: Preference<LanguageChoice> = {
  key: 'wica:language',
  values: LANGUAGE_CHOICES,
  usual: 'system',
  show: (choice) => showLanguage(choice === 'system' ? systemLanguage() : choice),
  read: ({ language }) => language,
  send: (client, choice) => client.setLanguage({ language: choice, system: systemLanguage() }),
}

/** Set once this browser's choice is a copy of the one Wica keeps, rather than the only one. */
const copied = ({ key }: { readonly key: string }) => `${key}-copied`

const listeners = new Set<() => void>()
const subscribe = (tell: () => void) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}
// Another tab of this browser shares the copy, so it shows a choice made here as soon as it is kept.
if (typeof window !== 'undefined')
  window.addEventListener('storage', () => {
    applyDisplay()
    for (const tell of listeners) tell()
  })
if (typeof window !== 'undefined') window.addEventListener('languagechange', () => show(LANGUAGE))
/** How many times something was chosen here, so that an older answer of Wica undoes none of it. */
let chosen = 0

export function choiceOf<V extends string>(preference: Preference<V>): V {
  if (typeof localStorage === 'undefined') return preference.usual
  const kept = localStorage.getItem(preference.key)
  return preference.values.find((value) => value === kept) ?? preference.usual
}

const show = <V extends string>(preference: Preference<V>) => {
  if (typeof document !== 'undefined')
    preference.show(choiceOf(preference), document.documentElement)
}

/** Shows on the page what this browser kept. */
export function applyDisplay() {
  show(THEME)
  show(SIZE)
  show(LANGUAGE)
}

/** Shows `choice` and keeps this browser's copy of it. */
export function keep<V extends string>(preference: Preference<V>, choice: V) {
  if (choice === choiceOf(preference)) return
  if (choice === preference.usual) localStorage.removeItem(preference.key)
  else localStorage.setItem(preference.key, choice)
  show(preference)
  for (const tell of listeners) tell()
}

/**
 * Takes the person's choice from their account. A choice made when only this browser kept it goes
 * to Wica once, unless Wica already has one.
 */
async function follow<V extends string>(
  preference: Preference<V>,
  account: AccountView,
  client: WicaClient,
) {
  const own = choiceOf(preference)
  const kept = preference.read(account)
  const before = localStorage.getItem(copied(preference)) === null
  if (kept === null && before && own !== preference.usual) {
    if ((await preference.send(client, own)).ok) localStorage.setItem(copied(preference), 'true')
    return
  }
  localStorage.setItem(copied(preference), 'true')
  keep(preference, kept ?? preference.usual)
}

/** Reads the person's choices from Wica, such as one a Wicamarade or another device just made. */
export async function readDisplay(client: WicaClient): Promise<void> {
  const at = chosen
  const account = await client.me()
  if (!account.ok || at !== chosen) return
  await Promise.all([
    follow(THEME, account.value, client),
    follow(SIZE, account.value, client),
    follow(LANGUAGE, account.value, client),
  ])
  // Wica writes emails and notifications in this device's language while the person chose none.
  const system = systemLanguage()
  if (account.value.systemLanguage !== system) await client.setLanguage({ system })
}

/** What is chosen, and the way to change it, which shows at once and is then kept by Wica. */
export function useDisplay<V extends string>(preference: Preference<V>): [V, (choice: V) => void] {
  const client = useWicaClient()
  const notice = useNotice()
  const choice = useSyncExternalStore(
    subscribe,
    () => choiceOf(preference),
    () => preference.usual,
  )
  return [
    choice,
    (next) => {
      const before = choice
      const mine = ++chosen
      keep(preference, next)
      void preference.send(client, next).then((kept) => {
        if (kept.ok) return localStorage.setItem(copied(preference), 'true')
        // Something chosen since stays.
        if (mine === chosen) keep(preference, before)
        notice({ text: describe(kept.failure), warn: true })
      })
    },
  ]
}

const LAST_VIEW = 'wica:dock'

/** The view the person used last at the side of a room, in any room. */
export const lastView = (): string | null =>
  typeof localStorage === 'undefined' ? null : localStorage.getItem(LAST_VIEW)

export const keepView = (id: string) => {
  if (typeof localStorage !== 'undefined') localStorage.setItem(LAST_VIEW, id)
}
