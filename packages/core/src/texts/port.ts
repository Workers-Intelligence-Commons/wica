// The texts Wica writes to a person from the server, such as an email or a notification, and those
// of the application on a computer, in the language they read (ADR 0098). What goes to a model stays in English and is not here.

import {
  firstSpoken,
  type Language,
  SOURCE_LANGUAGE,
} from '@workers-intelligence-commons/wica-client/api'
import { type Given, reasonsIn } from '@workers-intelligence-commons/wica-client/texts'
import { createInstance } from 'i18next'
import { agreements } from './en/agreements.ts'
import { desktop } from './en/desktop.ts'
import { emails } from './en/emails.ts'
import { house } from './en/house.ts'
import { notices } from './en/notices.ts'
import { agreements as agreementsFr } from './fr/agreements.ts'
import { desktop as desktopFr } from './fr/desktop.ts'
import { emails as emailsFr } from './fr/emails.ts'
import { house as houseFr } from './fr/house.ts'
import { labels } from './fr/labels.ts'
import { notices as noticesFr } from './fr/notices.ts'
import { reasons } from './fr/reasons.ts'

const en = { agreements, desktop, emails, house, notices } as const
type Texts = typeof en

const texts = createInstance()
// With its texts given here and nothing to load, it is ready as soon as this returns.
void texts.init({
  resources: {
    en,
    fr: {
      agreements: agreementsFr,
      desktop: desktopFr,
      emails: emailsFr,
      house: houseFr,
      notices: noticesFr,
    },
  },
  fallbackLng: SOURCE_LANGUAGE,
  ns: Object.keys(en),
  interpolation: { escapeValue: false },
})

type Plain<K> = K extends `${infer Base}_${'one' | 'other'}` ? Base : K
type TextOf<Area extends keyof Texts, Key> = {
  [K in keyof Texts[Area]]: Plain<K> extends Key ? Texts[Area][K] : never
}[keyof Texts[Area]]

/** Writes the text `key` of `area` in one language, with the values it names. */
export type Say = <Area extends keyof Texts, Key extends Plain<keyof Texts[Area]> & string>(
  area: Area,
  key: Key,
  ...values: Given<TextOf<Area, Key>>
) => string

export const sayIn = (language: Language): Say => {
  const say = texts.getFixedT(language) as unknown as (key: string, values?: object) => string
  return (area, key, ...[values]) => say(`${area}:${key}`, values)
}

/** The English name of a field in `language`; one that no translation knows stays as it is. */
export const labelIn = (language: Language, label: string): string =>
  language === SOURCE_LANGUAGE
    ? label
    : ((labels as Readonly<Record<string, string>>)[label] ?? label)

/** The language of whoever sent a request: the page says the one it shows. */
export const languageAsked = (header: string | null | undefined): Language =>
  firstSpoken((header ?? '').split(',').map((it) => it.split(';')[0] ?? ''))

// Why Wica refused something travels as an English sentence through every service, because an agent
// reads it as often as a person. It is put in the person's language in one place, where it leaves for
// their page: the English sentence is the key, with `{{name}}` where it holds a value.

const french = reasonsIn(reasons)

/**
 * The English `reason` in `language`. One that no translation knows, such as the words of a service
 * outside Wica, stays as it is.
 */
export function reasonIn(language: Language, reason: string): string {
  return language === SOURCE_LANGUAGE ? reason : french(reason)
}
