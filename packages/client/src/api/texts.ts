// How a text of Wica takes its values, and how an English sentence that travelled finds its words in
// another language (ADR 0098). The server and the programs of a computer share it.

/** The same keys as the English texts, with any words. */
export type Translated<T> = { readonly [K in keyof T]: string }

type Values<Text> = Text extends `${string}{{${infer Name}}}${infer Rest}`
  ? Name | Values<Rest>
  : never

/** The values a text names, as the last argument of what writes it: none when it names none. */
export type Given<Text> = [Values<Text>] extends [never]
  ? []
  : [values: Readonly<Record<Values<Text>, string | number>>]

/** `text` with each `{{name}}` replaced by its value. */
export const filled = (
  text: string,
  values: Readonly<Record<string, string | number>> = {},
): string => text.replaceAll(/\{\{(\w+)\}\}/gu, (_, name: string) => String(values[name] ?? ''))

type Reason = { readonly found: RegExp; readonly names: readonly string[]; readonly said: string }
const escaped = (text: string) => text.replaceAll(/[\\^$.*+?()[\]{}|]/gu, String.raw`\$&`)
const fixedLength = (english: string) => english.replaceAll(/\{\{\w+\}\}/gu, '').length

/**
 * Puts an English sentence in another language with `reasons`, whose keys are the English sentences
 * with `{{name}}` where they hold a value. A sentence it does not know stays as it is.
 */
export function reasonsIn(reasons: Readonly<Record<string, string>>): (reason: string) => string {
  const withValues: readonly Reason[] = Object.entries(reasons)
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
  return function translated(reason: string): string {
    const same = Object.hasOwn(reasons, reason) ? reasons[reason] : undefined
    if (same !== undefined) return same
    for (const { found, names, said } of withValues) {
      const values = found.exec(reason)?.slice(1)
      if (values === undefined) continue
      return said.replaceAll(/\{\{(\w+)\}\}/gu, (_, name: string) =>
        // A value can be a sentence of Wica's own, such as the name of what does not work.
        translated(values[names.indexOf(name)] ?? ''),
      )
    }
    return reason
  }
}
