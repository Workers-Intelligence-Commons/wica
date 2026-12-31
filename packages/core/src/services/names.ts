// The names of what a waiting call gives by identifier, so that the person who answers it reads
// which agent, organization or Connector it is about (ADR 0056).

import type { Principal } from '../auth/port.ts'
import { Refusal } from './contract.ts'
import type { Services } from './contract.ts'
import { isRecord } from './schema.ts'
import { chosenBy, type Whose, whoseIn } from './whose.ts'

/** The services that list what the person has under an `id` and a `name`, and where in the answer. */
const LISTS = [
  ['read_account', 'organizations'],
  ['list_agents', 'agents'],
  ['list_connectors', 'connectors'],
  ['list_skills', 'skills'],
  ['list_my_machines', 'machines'],
] as const

/** A name, with who chose it: an agent may read who waits too (ADR 0082). */
type Named = { readonly name: string; readonly whose: Whose }
type Found = readonly [id: string, named: Named]

const textsIn = (value: unknown): readonly string[] =>
  typeof value === 'string'
    ? [value]
    : Array.isArray(value)
      ? value.flatMap(textsIn)
      : isRecord(value)
        ? Object.values(value).flatMap(textsIn)
        : []

/**
 * Names each thing an input gives by its identifier, as `principal` may see it: what they may not
 * see keeps its identifier, so that a call never learns them the name of another's thing. The
 * lists are read once, for every input named after.
 */
export function namer(
  services: Services,
  principal: Principal,
): (input: unknown) => Promise<Readonly<Record<string, string>>> {
  const named = (row: unknown, of?: Whose): readonly Found[] => {
    if (!isRecord(row) || typeof row.id !== 'string') return []
    const name = row.name ?? row.title ?? row.label
    const whose = of ?? whoseIn(row)
    const own = typeof name === 'string' && name !== '' ? [[row.id, { name, whose }] as const] : []
    const { accounts } = row
    return [...own, ...(Array.isArray(accounts) ? accounts.flatMap((it) => named(it, whose)) : [])]
  }
  const read = async ([service, list]: (typeof LISTS)[number]) => {
    if (!services.all.has(service)) return []
    const answer = await services.byPerson(principal, service, {})
    if (answer instanceof Refusal || !isRecord(answer)) return []
    const rows: unknown = answer[list]
    return Array.isArray(rows) ? rows.flatMap((row) => named(row)) : []
  }
  let lists: Promise<ReadonlyMap<string, Named>> | undefined
  return async (input) => {
    const given = textsIn(input)
    if (given.length === 0) return {}
    lists ??= Promise.all(LISTS.map(read)).then((all) => new Map(all.flat()))
    const known = await lists
    const names = new Map(
      given.flatMap((id) => {
        const one = known.get(id)
        return one === undefined ? [] : [[id, one] as const]
      }),
    )
    const { conversation, catalogId, thing } = isRecord(input) ? input : {}
    if (typeof thing === 'string' && services.all.has('read_from_shelf'))
      for (const [id, one] of named(
        await services.byPerson(principal, 'read_from_shelf', { thing }),
      ))
        names.set(id, one)
    // A known service is given by its id in the catalog, which no list of the person's holds.
    if (typeof catalogId === 'string' && services.all.has('list_known_services')) {
      const catalog = await services.byPerson(principal, 'list_known_services', {})
      const entries: unknown = isRecord(catalog) ? catalog.entries : undefined
      const entry = Array.isArray(entries)
        ? entries.find((it) => isRecord(it) && it.id === catalogId)
        : undefined
      if (isRecord(entry) && typeof entry.name === 'string')
        names.set(catalogId, { name: entry.name, whose: { owner: principal.personId } })
    }
    if (typeof conversation === 'string' && !names.has(conversation))
      for (const [id, one] of named(
        await services.byPerson(principal, 'read_conversation_details', { conversation }),
      ))
        names.set(id, one)
    const each = Object.fromEntries([...names].map(([id, { whose }]) => [id, whose]))
    return chosenBy(Object.fromEntries([...names].map(([id, { name }]) => [id, name])), {
      owner: null,
      each,
    })
  }
}
