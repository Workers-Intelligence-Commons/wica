// The person's machines as services (ADR 0056): approve a machine that asks to pair, see the
// machines, share or remove them, register the servers Wica reaches as endpoints, and choose the
// Local servers every machine runs.

import { isLocalServers } from '../protocol/index.ts'
import type { Suite } from '../protocol/suites/index.ts'
import { type Authorization, type KindRights, type Principal, rightsOf } from '../authz/port.ts'
import type { PeopleStore } from '../auth/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import {
  chosenBy,
  type Input,
  list,
  NOTHING,
  object,
  quoted,
  Refusal,
  type Service,
  type ServiceCall,
  text,
} from '../services/port.ts'
import { pairings } from './pairing.ts'
import { type MachineLinks, machineResource, type MachineStore } from './port.ts'
import { type ThisComputer, thisComputerServices } from './this-computer.ts'

export type MachineServicesOptions = {
  readonly authorization: Authorization
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly store: MachineStore
  /** The names of the people whose machines are shared with the person. */
  readonly people: Pick<PeopleStore, 'get'>
  /** Wica's way to the connected machines, wherever their connection lives. */
  readonly links: MachineLinks
  /** The suites this server's runtime offers, to check the keys of pairings. */
  readonly suites: readonly Suite[]
  /**
   * Which addresses a person may register as an endpoint, an MCP server Wica reaches over
   * HTTP. Absent, nobody registers an endpoint.
   */
  readonly endpoints?: { readonly allow: (url: URL) => boolean }
  /** The computer a local Wica runs on (ADR 0071); absent on every other server. */
  readonly computer?: ThisComputer
  readonly now: () => Date
  readonly newId: () => string
}

/** The actions on machines, and how the API names one it does not find. */
const MACHINES: KindRights = {
  see: 'machine.see',
  use: 'machine.use',
  manage: 'machine.manage',
  unknown: 'UnknownMachine',
}

const missing = ({ _tag }: { readonly _tag: 'NotFound' | 'StorageUnavailable' }) =>
  new Refusal(_tag === 'NotFound' ? 'UnknownMachine' : 'StorageUnavailable')

const MACHINE_ID = text('The id of the machine, from list_my_machines.')

export function machineServices(options: MachineServicesOptions): readonly Service[] {
  const { store, links, now } = options
  const {
    denyOwn,
    erasable,
    managed: managedBy,
    seen,
  } = rightsOf(options.authorization, options.orgs)
  const pairing = pairings({ store, suites: options.suites, now })

  const online = async (id: string) => {
    const found = await links.online(id)
    return found.ok && found.value
  }
  const pushLocalServers = async (owner: string) => {
    const [servers, machines] = await Promise.all([
      store.localServers(owner),
      store.machines(owner),
    ])
    if (!servers.ok || !machines.ok) return
    await Promise.all(machines.value.map((m) => links.pushLocalServers(m.id, servers.value)))
  }

  /** What of the person's machines or endpoints `read` the caller may use or manage. */
  const shown = async <T extends Parameters<typeof machineResource>[0]>(
    principal: Principal,
    items: readonly T[],
  ) => {
    const kept = await seen(principal, MACHINES, items, machineResource)
    return kept instanceof Refusal ? kept : kept.map(({ item }) => item)
  }

  /** The machine the input names, once the caller may do `settled` with it. */
  const machineOf = ({ principal }: ServiceCall, id: unknown, settled = managedBy) =>
    settled(
      principal,
      MACHINES,
      () => store.machine(typeof id === 'string' ? id : ''),
      machineResource,
    )

  /** The person's own endpoint the input names, once the caller may manage it. */
  const managed = <T extends Parameters<typeof machineResource>[0]>(
    { principal, person }: ServiceCall,
    read: (owner: string) => ReturnType<MachineStore['endpoints']>,
    id: unknown,
  ) =>
    managedBy(
      principal,
      MACHINES,
      async () => {
        const all = await read(person)
        if (!all.ok) return all
        return {
          ok: true as const,
          value: (all.value.find((it) => it.id === id) as T | undefined) ?? null,
        }
      },
      machineResource,
    )

  /**
   * The right to what every machine of the person starts: an agent has it only when it was given
   * every machine, since it would otherwise act on those it was not given.
   */
  const everywhere = async ({ principal }: ServiceCall) =>
    principal.kind === 'agent' && principal.grants.machine !== null
      ? new Refusal(
          'Forbidden',
          'Local servers run on every machine of the person, and you were not given every one.',
        )
      : denyOwn(principal, 'machine.manage')

  return [
    ...(options.computer ? thisComputerServices(options.computer) : []),
    {
      name: 'approve_machine',
      kind: 'permission',
      right: 'machine.manage',
      description:
        'Pair a computer that shows a code, so agents can work on it: the person reads you the code the machine shows.',
      input: object({ code: text('The code the machine shows, such as K7QF-3MZD.') }, ['code']),
      says:
        async (_call, { code }) =>
        (say) =>
          say('agreements', 'approveMachine', {
            code: quoted(typeof code === 'string' ? code : ''),
          }),
      async run({ person }, { code }) {
        if (typeof code !== 'string')
          return new Refusal('InvalidRequest', 'The code must be a text.')
        const approved = await pairing.approve(person, code)
        if (!approved.ok) {
          const tag = approved.failure._tag
          return new Refusal(tag === 'NotFound' ? 'UnknownPairing' : tag)
        }
        const { machine, redirect } = approved.value
        return { machine: { id: machine.id, name: machine.name }, redirect }
      },
    },
    {
      name: 'list_my_machines',
      kind: 'read',
      right: 'machine.manage',
      description:
        "List the person's paired computers, and those of others they manage: whether each is online, what it runs, and who else may use it. `thisComputer`, on a Wica that runs on the person's own computer, says which of its folders are open to their agents and whether they run commands there.",
      input: NOTHING,
      async run({ principal, person }) {
        const viewer = await options.orgs.viewer(person)
        if (!viewer.ok) return new Refusal('StorageUnavailable')
        const all = await store.machinesFor(person, [...viewer.value.organizations.keys()])
        if (!all.ok) return new Refusal('StorageUnavailable')
        const found = await seen(principal, MACHINES, all.value, machineResource)
        if (found instanceof Refusal) return found
        const machines = found.filter(({ item, manage }) => item.owner === person || manage)
        const owners = new Map<string, string | null>()
        for (const { item } of machines) {
          if (owners.has(item.owner)) continue
          const owner = await options.people.get(item.owner)
          if (!owner.ok) return new Refusal('StorageUnavailable')
          owners.set(item.owner, owner.value?.name || null)
        }
        return {
          machines: await Promise.all(
            machines.map(async ({ item: m, erase }) =>
              chosenBy(
                {
                  id: m.id,
                  name: m.name,
                  suite: m.suite,
                  online: await online(m.id),
                  lastSeenAt: m.lastSeenAt?.toISOString() ?? null,
                  description: m.description,
                  visibility: m.visibility,
                  owner: { id: m.owner, name: owners.get(m.owner) ?? null },
                  erase,
                },
                { owner: m.owner, things: [{ kind: 'machine', id: m.id, level: 'manage' }] },
              ),
            ),
          ),
          ...(options.computer ? { thisComputer: options.computer.view() } : {}),
        }
      },
    },
    {
      name: 'remove_machine',
      kind: 'change',
      personal: true,
      right: 'machine.manage',
      description:
        "Remove a computer of the person's, which only its owner does. It disconnects, and must be paired again to come back.",
      input: object({ machine: MACHINE_ID }, ['machine']),
      async run(call, input) {
        const machine = await machineOf(call, input.machine, erasable)
        if (machine instanceof Refusal) return machine
        const removed = await store.removeMachine(machine.owner, machine.id)
        if (!removed.ok) return missing(removed.failure)
        // The removed machine's key no longer opens a session; its open one ends now.
        await links.disconnect(machine.id)
        return null
      },
    },
    {
      name: 'list_endpoints',
      kind: 'read',
      right: 'machine.manage',
      description:
        'List the endpoints of the person: the servers that give tools to their agents by an address, as a machine does.',
      input: NOTHING,
      async run({ principal, person }) {
        const all = await store.endpoints(person)
        if (!all.ok) return new Refusal('StorageUnavailable')
        const endpoints = await shown(principal, all.value)
        if (endpoints instanceof Refusal) return endpoints
        return {
          endpoints: await Promise.all(
            endpoints.map(async (e) => ({
              id: e.id,
              name: e.name,
              url: e.url,
              online: await online(e.id),
              createdAt: e.createdAt.toISOString(),
            })),
          ),
        }
      },
    },
    {
      name: 'add_endpoint',
      kind: 'change',
      right: 'machine.manage',
      description: 'Register an endpoint: an MCP server Wica reaches at its address, as a machine.',
      input: object({ name: text('A short name.'), url: text('Its http or https address.') }, [
        'name',
        'url',
      ]),
      async run({ person }, { name, url }) {
        if (!options.endpoints)
          return new Refusal('NotOffered', 'This server registers no endpoint.')
        if (typeof name !== 'string' || name.trim() === '' || name.length > 200)
          return new Refusal('InvalidRequest', 'The name must be a short text.')
        const parsed = typeof url === 'string' && URL.canParse(url) ? new URL(url) : null
        if (parsed === null || !['http:', 'https:'].includes(parsed.protocol))
          return new Refusal('InvalidRequest', 'The address must be an http or https address.')
        if (!options.endpoints.allow(parsed))
          return new Refusal('InvalidRequest', 'This server does not reach that address.')
        const id = options.newId()
        const put = await store.putEndpoint({
          id,
          owner: person,
          name: name.trim(),
          url: parsed.toString(),
          createdAt: now(),
        })
        return put.ok ? { id } : new Refusal('StorageUnavailable')
      },
    },
    {
      name: 'remove_endpoint',
      kind: 'change',
      personal: true,
      right: 'machine.manage',
      description: "Remove an endpoint of the person's.",
      input: object({ endpoint: text('The id of the endpoint, from list_endpoints.') }, [
        'endpoint',
      ]),
      async run(call, input) {
        const endpoint = await managed(call, (owner) => store.endpoints(owner), input.endpoint)
        if (endpoint instanceof Refusal) return endpoint
        const removed = await store.removeEndpoint(call.person, endpoint.id)
        return removed.ok ? null : missing(removed.failure)
      },
    },
    {
      name: 'list_local_servers',
      kind: 'read',
      right: everywhere,
      description:
        "List the Local servers: the programs every computer of the person's starts to give tools to their agents.",
      input: NOTHING,
      async run({ person }) {
        const servers = await store.localServers(person)
        return servers.ok ? { localServers: servers.value } : new Refusal('StorageUnavailable')
      },
    },
    {
      name: 'set_local_server',
      kind: 'change',
      right: everywhere,
      description:
        "Add or change a Local server: a program every computer of the person's starts, which gives its tools to their agents.",
      input: object(
        {
          name: text('Its name.'),
          command: text('The program to start.'),
          args: list({ type: 'string' }, 'Its arguments.'),
        },
        ['name', 'command', 'args'],
      ),
      async run({ person }, input: Input) {
        const candidate: unknown = [input]
        if (!isLocalServers(candidate))
          return new Refusal(
            'InvalidRequest',
            'The command must be a text and its arguments a list of texts.',
          )
        const [server] = candidate as [(typeof candidate)[number]]
        const put = await store.putLocalServer(person, {
          name: server.name,
          command: server.command,
          args: server.args,
        })
        if (!put.ok) return new Refusal('StorageUnavailable')
        await pushLocalServers(person)
        return null
      },
    },
    {
      name: 'remove_local_server',
      kind: 'change',
      personal: true,
      right: everywhere,
      description: "Remove a Local server from every computer of the person's.",
      input: object({ name: text('Its name.') }, ['name']),
      async run({ person }, { name }) {
        const removed = await store.removeLocalServer(person, String(name))
        if (!removed.ok) return missing(removed.failure)
        await pushLocalServers(person)
        return null
      },
    },
  ]
}
