// What the crab with no name proposes to be (ADR 0074), as its sheet shows it and as the person
// changes it before accepting. Pure.

/** The Wicamarade proposed: what `create_agent` would make. */
export type Proposal = {
  readonly name: string
  readonly context: string
  readonly connectors: readonly string[]
  /** The folder it goes in; empty for none. */
  readonly folder: string
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')

/** The proposal in the input of the call that waits. */
export function proposalOf(input: unknown): Proposal {
  const { name, context, connectors, folder } = (input ?? {}) as Readonly<Record<string, unknown>>
  return {
    name: text(name),
    context: text(context),
    connectors: Array.isArray(connectors) ? connectors.filter((id) => typeof id === 'string') : [],
    folder: text(folder),
  }
}

/** What the person changed in the proposal; nothing when they took it as it was. */
export function changesOf(from: Proposal, to: Proposal): Readonly<Record<string, unknown>> | null {
  const same = new Set(from.connectors)
  const changed = {
    ...(to.name.trim() === from.name ? {} : { name: to.name.trim() }),
    ...(to.connectors.length === same.size && to.connectors.every((id) => same.has(id))
      ? {}
      : { connectors: to.connectors }),
    ...(to.folder === from.folder ? {} : { folder: to.folder }),
  }
  return Object.keys(changed).length === 0 ? null : changed
}

const joined = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/**
 * Who it works for, what it uses and where it goes, in one or two sentences: all the person has not
 * been told in the conversation. `worksFor` is `null` for someone in no organization.
 */
export function placeWords(
  worksFor: string | null,
  tools: readonly string[],
  folder: string,
): string {
  const uses = tools.length === 0 ? 'uses none of your tools yet' : `uses ${joined(tools)}`
  return [
    worksFor === null ? `It ${uses}.` : `It works for ${worksFor}, and ${uses}.`,
    ...(folder === '' ? [] : [`It goes in the folder ${folder}.`]),
  ].join(' ')
}
