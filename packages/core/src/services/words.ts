// The words of the sentences Wica asks an agreement with (ADR 0056). What an agent, a program or
// another person wrote is always shown as a name between quotes, which it cannot close itself, so
// nothing in it reads as Wica's own words.

/** `name` between quotes, on one line, without any quote or invisible character of its own. */
export const quoted = (name: string): string =>
  `“${name
    .replaceAll(/[\p{C}\p{Z}]+/gu, ' ')
    .replaceAll(/[“”„‟«»"]/gu, '')
    .trim()}”`

/**
 * The name of `one` between quotes, with its identifier when another of `all` reads the same: two
 * people, or two things, of one name must not make the same sentence.
 */
export function quotedAmong(
  one: { readonly id: string; readonly name: string },
  all: Iterable<{ readonly id: string; readonly name: string }>,
): string {
  const said = quoted(one.name)
  const reads = said.toLowerCase()
  for (const other of all)
    if (other.id !== one.id && quoted(other.name).toLowerCase() === reads)
      return `${said} (id ${quoted(one.id)})`
  return said
}

/** `names`, each between quotes. */
export const quotedList = (names: readonly string[]): string => names.map(quoted).join(', ')

const DAY = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' })
const TIME = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone: 'UTC' })

/** An ISO 8601 date as the person reads it, in UTC: Wica does not know where they are. */
export const momentWords = (iso: string): string => {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? quoted(iso) : `${DAY.format(at)} at ${TIME.format(at)} UTC`
}
