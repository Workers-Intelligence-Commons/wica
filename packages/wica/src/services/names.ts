// The names of what a waiting call gives by identifier, so that the person who answers it reads
// which agent, organization or Connector it is about (ADR 0056).

import type { Principal } from '../auth/port.ts'
import { Refusal } from './contract.ts'
import type { Services } from './contract.ts'
import { isRecord } from './schema.ts'

/** The services that list what the person has under an `id` and a `name`, and where in the answer. */
const LISTS = [
  ['read_account', 'organizations'],
  ['list_agents', 'agents'],
  ['list_connectors', 'connectors'],
  ['list_skills', 'skills'],
  ['list_my_machines', 'machines'],
] as const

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
  const named = (row: unknown): readonly (readonly [string, string])[] => {
    if (!isRecord(row) || typeof row.id !== 'string') return []
    const name = row.name ?? row.title ?? row.label
    const own = typeof name === 'string' && name !== '' ? [[row.id, name] as const] : []
    return [...own, ...(Array.isArray(row.accounts) ? row.accounts.flatMap(named) : [])]
  }
  const read = async ([service, list]: (typeof LISTS)[number]) => {
    if (!services.all.has(service)) return []
    const answer = await services.byPerson(principal, service, {})
    if (answer instanceof Refusal || !isRecord(answer)) return []
    const rows: unknown = answer[list]
    return Array.isArray(rows) ? rows.flatMap(named) : []
  }
  let lists: Promise<ReadonlyMap<string, string>> | undefined
  return async (input) => {
    const given = textsIn(input)
    if (given.length === 0) return {}
    lists ??= Promise.all(LISTS.map(read)).then((all) => new Map(all.flat()))
    const known = await lists
    const names = Object.fromEntries(
      given.flatMap((id) => {
        const name = known.get(id)
        return name === undefined ? [] : [[id, name] as const]
      }),
    )
    const { conversation, catalogId, thing } = isRecord(input) ? input : {}
    if (typeof thing === 'string' && services.all.has('read_from_shelf'))
      Object.assign(
        names,
        Object.fromEntries(named(await services.byPerson(principal, 'read_from_shelf', { thing }))),
      )
    // A known service is given by its id in the catalog, which no list of the person's holds.
    if (typeof catalogId === 'string' && services.all.has('list_known_services')) {
      const catalog = await services.byPerson(principal, 'list_known_services', {})
      const entries: unknown = isRecord(catalog) ? catalog.entries : undefined
      const entry = Array.isArray(entries)
        ? entries.find((it) => isRecord(it) && it.id === catalogId)
        : undefined
      if (isRecord(entry) && typeof entry.name === 'string') names[catalogId] = entry.name
    }
    if (typeof conversation !== 'string' || conversation in names) return names
    const other = await services.byPerson(principal, 'read_conversation_details', { conversation })
    return { ...names, ...Object.fromEntries(named(other)) }
  }
}
