// The texts Wica writes to a person from the server, such as an email or a notification, in the
// language they read (ADR 0098). What goes to a model stays in English and is not here.

import {
  firstSpoken,
  type Language,
  SOURCE_LANGUAGE,
} from '@workers-intelligence-commons/wica-client/api'
import { createInstance } from 'i18next'
import { agreements } from './en/agreements.ts'
import { emails } from './en/emails.ts'
import { notices } from './en/notices.ts'
import { agreements as agreementsFr } from './fr/agreements.ts'
import { emails as emailsFr } from './fr/emails.ts'
import { labels } from './fr/labels.ts'
import { notices as noticesFr } from './fr/notices.ts'
import { reasons } from './fr/reasons.ts'

const en = { agreements, emails, notices } as const
type Texts = typeof en

const texts = createInstance()
// With its texts given here and nothing to load, it is ready as soon as this returns.
void texts.init({
  resources: { en, fr: { agreements: agreementsFr, emails: emailsFr, notices: noticesFr } },
  fallbackLng: SOURCE_LANGUAGE,
  ns: Object.keys(en),
  interpolation: { escapeValue: false },
})

type Plain<K> = K extends `${infer Base}_${'one' | 'other'}` ? Base : K
type Values<Text> = Text extends `${string}{{${infer Name}}}${infer Rest}`
  ? Name | Values<Rest>
  : never
type TextOf<Area extends keyof Texts, Key> = {
  [K in keyof Texts[Area]]: Plain<K> extends Key ? Texts[Area][K] : never
}[keyof Texts[Area]]
type Given<Text> = [Values<Text>] extends [never]
  ? []
  : [values: Readonly<Record<Values<Text>, string | number>>]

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

type Reason = { readonly found: RegExp; readonly names: readonly string[]; readonly said: string }
const escaped = (text: string) => text.replaceAll(/[\\^$.*+?()[\]{}|]/gu, String.raw`\$&`)
const withValues: readonly Reason[] = Object.entries<string>(reasons)
  .filter(([english]) => english.includes('{{'))
  // The one with the most words of its own first, so that a wide one never takes its place.
  .toSorted(([a], [b]) => fixedLength(b) - fixedLength(a))
  .map(([english, said]) => {
    const names: string[] = []
    const pattern = english
      .split(/(\{\{\w+\}\})/u)
      .map((part) => {
        const name = /^\{\{(\w+)\}\}$/u.exec(part)?.[1]
        if (name === undefined) return escaped(part)
        names.push(name)
        return '(.+?)'
      })
      .join('')
    return { found: new RegExp(`^${pattern}$`, 'su'), names, said }
  })
function fixedLength(english: string) {
  return english.replaceAll(/\{\{\w+\}\}/gu, '').length
}

/**
 * The English `reason` in `language`. One that no translation knows, such as the words of a service
 * outside Wica, stays as it is.
 */
export function reasonIn(language: Language, reason: string): string {
  if (language === SOURCE_LANGUAGE) return reason
  const same = (reasons as Readonly<Record<string, string>>)[reason]
  if (same !== undefined) return same
  for (const { found, names, said } of withValues) {
    const values = found.exec(reason)?.slice(1)
    if (values === undefined) continue
    return said.replaceAll(/\{\{(\w+)\}\}/gu, (_, name: string) =>
      // A value can be a sentence of Wica's own, such as the name of what does not work.
      reasonIn(language, values[names.indexOf(name)] ?? ''),
    )
  }
  return reason
}
