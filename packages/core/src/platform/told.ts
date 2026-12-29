// The storage of one server, which tells what is under way when it changes someone's rights
// (ADR 0082): the streams they read and the calls that run for them ask again at once. A change
// that reaches no process of theirs is found a moment later, when they ask by themselves.

import { type AccessTo, rightsStream, THINGS_RIGHTS } from '../authz/port.ts'
import type { WicaPorts } from '../options.ts'
import type { AgentsStorage } from '../runtime.ts'
import type { Result } from '../result.ts'
import type { Owner } from '../secrets/port.ts'
import type { Wake } from '../sync/port.ts'

/** Tells the people named, or everyone when nobody is, that their rights may have changed. */
export type TellRights = (people: readonly string[] | null) => Promise<void>

type Told = Pick<
  WicaPorts,
  | 'orgs'
  | 'access'
  | 'contacts'
  | 'links'
  | 'machines'
  | 'connectors'
  | 'banks'
  | 'models'
  | 'spending'
>

/** `change`, which tells `who` once it is kept. */
const then =
  <A extends readonly unknown[], R extends Result<unknown, { readonly _tag: string }>>(
    change: (...args: A) => Promise<R>,
    tell: (...args: A) => Promise<void>,
  ) =>
  async (...args: A): Promise<R> => {
    const changed = await change(...args)
    if (changed.ok) await tell(...args)
    return changed
  }

/** Wakes this server's streams and calls, and `elsewhere` those of people who live apart. */
export function tellRights(wake: Wake, elsewhere?: TellRights): TellRights {
  return async (people) => {
    const streams = [...(people ?? []).map(rightsStream), THINGS_RIGHTS]
    await Promise.all([
      ...streams.map((stream) => wake.notify(stream, { kind: 'rights' })),
      elsewhere?.(people),
    ])
  }
}

/** The ports whose changes of rights are told. */
export function toldPorts<P extends Told>(ports: P, tell: TellRights): P {
  const { orgs, access, contacts, links, machines, connectors, banks, models, spending } = ports
  const all = () => tell(null)
  const those = async (to: AccessTo) => {
    if (to.kind === 'everyone') return tell(null)
    if (to.kind === 'person') return tell([to.personId])
    const members = await orgs.members(to.organizationId)
    return tell(members.ok ? members.value.map(({ personId }) => personId) : null)
  }
  /** Those who spend on a key of the payer now, wherever their Wicamarades live. */
  const spenders = async (payer: Owner) => {
    const found = await spending.underWay(payer)
    return tell(found.ok ? found.value : null)
  }
  return {
    ...ports,
    orgs: {
      ...orgs,
      setMember: then(orgs.setMember, (_, { personId }) => tell([personId])),
      removeMember: then(orgs.removeMember, (_, personId) => tell([personId])),
      setInstanceAdmin: then(orgs.setInstanceAdmin, (personId) => tell([personId])),
    },
    access: {
      ...access,
      give: then(access.give, (_kind, _id, { to }) => those(to)),
      take: then(access.take, (_kind, _id, to) => those(to)),
      takeAll: then(access.takeAll, (_by, personId) => tell([personId])),
      // What they gave reaches others, whom only what is left names.
      part: then(access.part, all),
      handOver: then(access.handOver, (from, to) => tell([from, to])),
    },
    contacts: {
      ...contacts,
      block: then(contacts.block, (personId, blocked) => tell([personId, blocked])),
    },
    links: {
      ...links,
      part: then(links.part, all),
      async close(id) {
        // Once the link is gone, nothing says who had come by it.
        const came = await access.through(id)
        const closed = await links.close(id)
        if (closed.ok) await tell(came.ok ? came.value : null)
        return closed
      },
    },
    // What runs on a bank or on a key ends with it.
    banks: { ...banks, remove: then(banks.remove, all), setPayer: then(banks.setPayer, all) },
    models: {
      ...models,
      disconnect: then(models.disconnect, spenders),
      removeServer: then(models.removeServer, spenders),
    },
    machines: {
      ...machines,
      removeMachine: then(machines.removeMachine, all),
    },
    connectors: {
      ...connectors,
      update: then(connectors.update, all),
      remove: then(connectors.remove, all),
    },
  }
}

/** The agents' storage, which tells when what an agent is given changes. */
export function toldStorage(storage: AgentsStorage, tell: TellRights): AgentsStorage {
  const { store } = storage
  return {
    ...storage,
    store: {
      ...store,
      async updateConversation(id, patch) {
        const changed = await store.updateConversation(id, patch)
        if (changed.ok && patch.grants !== undefined) await tell(null)
        return changed
      },
    },
  }
}
