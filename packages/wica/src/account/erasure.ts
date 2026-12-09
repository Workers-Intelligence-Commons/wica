// Erasing a person's account and the guests nobody uses any more (ADR 0027, 0029). Each module
// erases what it holds through its own port; this file only asks them in an order where a failure
// half way leaves the person able to sign in and run the erasure again.

import { type Agents, TRASH_DAYS } from '../agents/port.ts'
import type { GuestStore, PeopleStore, SignInMethod } from '../auth/port.ts'
import { guestOwnerId } from '../authz/port.ts'
import type { ConnectorStore } from '../connectors/port.ts'
import type { ConsentStore } from '../consent/port.ts'
import type { MachineStore } from '../machines/port.ts'
import { type ModelAccessStore, ownerKey } from '../models/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import type { Quotas } from '../quotas/port.ts'
import { fail, ok, type Result } from '../result.ts'
import type { SecretStore } from '../secrets/port.ts'
import type { SkillStore } from '../skills/port.ts'

/** Minutes after a sign-in during which a person may delete their account (ADR 0027). */
export const FRESH_SIGN_IN_MINUTES = 5

/** Days without a message after which Wica forgets a guest (ADR 0029). */
export const GUEST_IDLE_DAYS = TRASH_DAYS

/** Guests one purge forgets at most; the next purge goes on. */
const GUEST_BATCH = 100

export type ErasureFailure =
  /**
   * A step could not reach its storage. `step` names it: what came before it is erased, what
   * comes after it is not, and running the erasure again goes on from there.
   */
  | { readonly _tag: 'StorageUnavailable'; readonly step: string; readonly cause: unknown }
  /** The person is the last owner of the organization, which needs another owner first. */
  | { readonly _tag: 'LastOwner'; readonly organizationId: string }

export type ErasureDeps = {
  readonly agents: Pick<Agents, 'eraseOwner'>
  readonly people: Pick<PeopleStore, 'identities' | 'erase'>
  /** The sign-in methods, which forget the accounts they keep for the person's identities. */
  readonly methods: readonly Pick<SignInMethod, 'id' | 'forget'>[]
  readonly orgs: Pick<
    OrgStore,
    'viewer' | 'members' | 'removeMember' | 'setInstanceAdmin' | 'groupsOf' | 'changeGroupMembers'
  >
  readonly skills: Pick<SkillStore, 'ownedBy' | 'remove'>
  readonly connectors: Pick<ConnectorStore, 'visibleTo' | 'remove'>
  readonly secrets: Pick<SecretStore, 'list' | 'remove'>
  readonly machines: Pick<
    MachineStore,
    | 'machines'
    | 'removeMachine'
    | 'endpoints'
    | 'removeEndpoint'
    | 'localServers'
    | 'removeLocalServer'
    | 'backgroundCalls'
    | 'removeBackgroundCall'
  >
  /**
   * Ends the open connection of a removed machine, as removing it from the settings does. Absent,
   * Wica serves no machine, so none is connected.
   */
  readonly disconnect?: (machineId: string) => Promise<unknown>
  readonly models: Pick<ModelAccessStore, 'forget'>
  readonly quotas: Pick<Quotas, 'forget'>
  readonly consents: Pick<ConsentStore, 'forget'>
}

export type Erasure = {
  /**
   * Erases everything the person owns: their conversations and agents, in the trash or not,
   * their skills, Connectors, secrets, machines and settings, their memberships and answers, then
   * the ways they sign in and the person. What their organizations own stays. Fails with
   * `LastOwner`, changing nothing, while an organization has them as its only owner.
   */
  eraseAccount(personId: string): Promise<Result<void, ErasureFailure>>
}

type Failed = { readonly _tag: string; readonly cause?: unknown }

/** A step's result, its failure named by the step. */
const step = <A>(name: string, result: Result<A, Failed>): Result<A, ErasureFailure> =>
  result.ok
    ? result
    : fail({
        _tag: 'StorageUnavailable',
        step: name,
        cause: result.failure.cause ?? result.failure,
      })

/** Runs each step in order, and stops at the first that fails. */
async function inOrder(
  steps: readonly (() => Promise<Result<unknown, ErasureFailure>>)[],
): Promise<Result<void, ErasureFailure>> {
  for (const run of steps) {
    const done = await run()
    if (!done.ok) return done
  }
  return ok(undefined)
}

/** Removes each item `list` gives with `remove`, under the step `name`. */
const each =
  <T>(
    name: string,
    list: () => Promise<Result<readonly T[], Failed>>,
    remove: (item: T) => Promise<Result<unknown, Failed>>,
  ) =>
  async (): Promise<Result<void, ErasureFailure>> => {
    const items = step(name, await list())
    if (!items.ok) return items
    for (const item of items.value) {
      const removed = await remove(item)
      // Something already gone, as after an erasure run again, is what this step wants.
      if (!removed.ok && removed.failure._tag !== 'NotFound') return step(name, removed)
    }
    return ok(undefined)
  }

export function createErasure(deps: ErasureDeps): Erasure {
  /** The first organization the person owns alone, or `null`. */
  async function ownedAlone(personId: string): Promise<Result<string | null, ErasureFailure>> {
    const viewer = step('organizations', await deps.orgs.viewer(personId))
    if (!viewer.ok) return viewer
    for (const [organizationId, role] of viewer.value.organizations) {
      if (role !== 'owner') continue
      const members = step('organizations', await deps.orgs.members(organizationId))
      if (!members.ok) return members
      const others = members.value.filter((m) => m.role === 'owner' && m.personId !== personId)
      if (others.length === 0) return ok(organizationId)
    }
    return ok(null)
  }

  return {
    async eraseAccount(personId) {
      const alone = await ownedAlone(personId)
      if (!alone.ok) return alone
      if (alone.value !== null) return fail({ _tag: 'LastOwner', organizationId: alone.value })
      const viewer = step('organizations', await deps.orgs.viewer(personId))
      if (!viewer.ok) return viewer
      const organizationIds = [...viewer.value.organizations.keys()]
      const person = { kind: 'person', id: personId } as const
      // What signs the person in goes last, so that a failure before leaves them able to sign in
      // and delete their account again.
      return inOrder([
        async () => step('conversations', await deps.agents.eraseOwner(personId)),
        each(
          'skills',
          () => deps.skills.ownedBy(personId),
          (skill) => deps.skills.remove(skill.id),
        ),
        each(
          'connectors',
          async () => {
            const visible = await deps.connectors.visibleTo({ personId, organizationIds })
            if (!visible.ok) return visible
            return ok(
              visible.value.filter(
                ({ placement: { owner } }) =>
                  owner.kind === 'person' && owner.personId === personId,
              ),
            )
          },
          (connector) => deps.connectors.remove(connector.id),
        ),
        each(
          'secrets',
          () => deps.secrets.list(person),
          (secret) => deps.secrets.remove(secret.ref),
        ),
        each(
          'machines',
          () => deps.machines.machines(personId),
          async (machine) => {
            const removed = await deps.machines.removeMachine(personId, machine.id)
            // The machine's connection ends now; a failure leaves it to drop on its own, since
            // the machine no longer exists for Wica.
            if (removed.ok) await deps.disconnect?.(machine.id).catch(() => undefined)
            return removed
          },
        ),
        each(
          'machines',
          () => deps.machines.endpoints(personId),
          (endpoint) => deps.machines.removeEndpoint(personId, endpoint.id),
        ),
        each(
          'machines',
          () => deps.machines.localServers(personId),
          (server) => deps.machines.removeLocalServer(personId, server.name),
        ),
        each(
          'machines',
          async () => {
            const calls = await deps.machines.backgroundCalls()
            return calls.ok ? ok(calls.value.filter((call) => call.owner === personId)) : calls
          },
          (call) => deps.machines.removeBackgroundCall(call.conversationId, call.callId),
        ),
        async () => step('models', await deps.models.forget(personId, ownerKey(person))),
        async () => step('quotas', await deps.quotas.forget(`person:${personId}`)),
        async () => step('consents', await deps.consents.forget(personId)),
        each(
          'organizations',
          () => deps.orgs.groupsOf(personId),
          (group) => deps.orgs.changeGroupMembers(group.id, [], [personId]),
        ),
        each(
          'organizations',
          async () => ok(organizationIds),
          (organizationId) => deps.orgs.removeMember(organizationId, personId),
        ),
        async () => step('organizations', await deps.orgs.setInstanceAdmin(personId, false)),
        each(
          'identities',
          () => deps.people.identities(personId),
          async (identity) => {
            const method = deps.methods.find((m) => m.id === identity.provider)
            return method?.forget ? method.forget(identity.subject) : ok(undefined)
          },
        ),
        async () => step('person', await deps.people.erase(personId)),
      ])
    },
  }
}

/**
 * Forgets the guests that sent no message for `GUEST_IDLE_DAYS` days: their conversations, their
 * keys and the counts of the days before today, a batch at a time. Returns how many it forgot.
 * `eraseConversations` erases the conversations of a guest's owner id wherever they live, such as
 * in the guest's own Durable Object on Cloudflare.
 */
export async function forgetIdleGuests(deps: {
  readonly guests: Pick<GuestStore, 'idle' | 'delete' | 'forgetCountsBefore'>
  readonly eraseConversations: (ownerId: string) => Promise<Result<void, Failed>>
  readonly now: () => Date
}): Promise<Result<number, ErasureFailure>> {
  const now = deps.now()
  const before = new Date(now.getTime() - GUEST_IDLE_DAYS * 86_400_000)
  const idle = step('guests', await deps.guests.idle(before, GUEST_BATCH))
  if (!idle.ok) return idle
  for (const guestId of idle.value) {
    // The conversations go before the key, so a failure leaves the key to find them again.
    const erased = step('guests', await deps.eraseConversations(guestOwnerId(guestId)))
    if (!erased.ok) return erased
    const removed = step('guests', await deps.guests.delete(guestId))
    if (!removed.ok) return removed
  }
  const counts = step(
    'guests',
    await deps.guests.forgetCountsBefore(now.toISOString().slice(0, 10)),
  )
  return counts.ok ? ok(idle.value.length) : counts
}
