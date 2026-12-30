// How a message calls someone: an `@` before a name wakes that Wicamarade, and nothing else does
// (ADR 0086). Wica reads the messages with this, and the interface writes the names with it.

/** A Wicamarade as a message can name it, with the username of whose it is when it is known. */
export type Mentionable = {
  readonly id: string
  readonly name: string
  readonly owner: string
  readonly ownerName?: string | null | undefined
  /** What some who write read as its name, which calls it too. Of a name and an alias of one length, the name calls. */
  readonly alias?: string | undefined
}

const plain = (text: string) => text.normalize('NFC').toLowerCase()
/** A name as it is written after the `@`: a space would end it for whoever reads. */
const handleOf = (name: string) => name.trim().replace(/\s+/gu, '-')

/** The text without what it quotes, whose names call nobody. */
export const withoutQuotes = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !/^ {0,3}>/u.test(line))
    .join('\n')

/** What names `member` among the others: with whose it is when two have the same name. */
export function mentionOf(member: Mentionable, among: readonly Mentionable[]): string {
  const handle = handleOf(member.name)
  const twice = among.some(
    ({ id, name }) => id !== member.id && plain(handleOf(name)) === plain(handle),
  )
  return twice && member.ownerName ? `@${member.ownerName}/${handle}` : `@${handle}`
}

/** Whether a name that ends here is whole. */
const ends = (rest: string) => !/^(?:[\p{L}\p{N}_]|-[\p{L}\p{N}])/u.test(rest)

/**
 * The Wicamarades a message calls, in the order of `among`. Of two with one name, a bare name is the
 * one of whoever writes, else the first that came.
 */
export function mentionedIn(
  text: string,
  among: readonly Mentionable[],
  writer?: string,
): readonly string[] {
  const read = plain(withoutQuotes(text))
  const called = new Set<string>()
  /** Those whose name, or alias when no name is as long, is the longest that `rest` begins with. */
  const longest = (rest: string) => {
    let best: { readonly length: number; readonly all: Mentionable[] } = { length: 0, all: [] }
    for (const nameOf of [
      ({ name }: Mentionable) => name,
      ({ alias = '' }: Mentionable) => alias,
    ]) {
      const before = best.length
      for (const member of among) {
        const given = nameOf(member).trim()
        if (given === '') continue
        const names = [plain(given), plain(handleOf(given))]
        const owner = member.ownerName ? `${plain(member.ownerName)}/` : null
        const forms = owner === null ? names : [...names, ...names.map((name) => owner + name)]
        for (const form of forms) {
          if (!rest.startsWith(form) || !ends(rest.slice(form.length))) continue
          if (form.length > best.length) best = { length: form.length, all: [member] }
          else if (
            form.length === best.length &&
            best.length > before &&
            !best.all.includes(member)
          )
            best.all.push(member)
        }
      }
    }
    return best.all
  }
  for (const { index } of read.matchAll(/(?<![\p{L}\p{N}_@/.-])@/gu)) {
    const all = longest(read.slice(index + 1))
    const one = all.find(({ owner }) => owner === writer) ?? all[0]
    if (one) called.add(one.id)
  }
  return among.flatMap(({ id }) => (called.has(id) ? [id] : []))
}

const QUOTE_MAX = 140

/** The beginning of a message as a Markdown quote, without what it quoted itself. */
export function quoteOf(text: string): string {
  const first =
    withoutQuotes(text)
      .split(/\n\s*\n/u)
      .map((part) => part.trim())
      .find((part) => part !== '') ?? ''
  const words = first.replaceAll('**', '').replace(/\s+/gu, ' ')
  const short = [...words]
  return `> ${short.length > QUOTE_MAX ? `${short.slice(0, QUOTE_MAX).join('').trimEnd()}…` : words}`
}

/** What a reply to a message begins with: its quote, then the `@` of who wrote it when it has one. */
export const answerTo = (text: string, mention?: string): string =>
  `${quoteOf(text)}\n\n${mention === undefined ? '' : `${mention} `}`
