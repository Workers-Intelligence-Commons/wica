// What someone shares from an access of theirs, rather than for the owner of the thing, holds only
// while they may still say who it is shared with (ADR 0082). Here is what holds of the accesses to a
// thing, and what ends the rest, links included: when an access is taken away, and when a role
// changes.

import type { Access, SharedKind } from '../access-rows.ts'
import { isLinked } from '../access-rows.ts'
import type { LinkStore } from '../links/port.ts'
import type { OrgStore, Role } from '../orgs/port.ts'
import { ok, type Result } from '../result.ts'
import type { AccessStore } from './access.ts'

type Failed = { readonly _tag: string }

/** The role someone has in an organization, or `null`. */
export type RoleIn = (
  personId: string,
  organizationId: string,
) => Promise<Result<Role | null, Failed>>

/** The role that applies now, a temporary one included. */
export const roleNow =
  (orgs: Pick<OrgStore, 'viewer'>): RoleIn =>
  async (personId, organizationId) => {
    const viewer = await orgs.viewer(personId)
    return viewer.ok ? ok(viewer.value.organizations.get(organizationId) ?? null) : viewer
  }

/** Whether one of `held` lets the person say who the thing is shared with. */
export async function managesBy(
  held: readonly Access[],
  personId: string,
  roleIn: RoleIn,
): Promise<Result<boolean, Failed>> {
  for (const { to, level } of held) {
    if (level !== 'manage') continue
    if (to.kind === 'everyone') return ok(true)
    if (to.kind === 'person') {
      if (to.personId === personId) return ok(true)
      continue
    }
    const role = await roleIn(personId, to.organizationId)
    if (!role.ok) return role
    // A viewer only sees what is shared with their organization.
    if (role.value !== null && role.value !== 'viewer') return ok(true)
  }
  return ok(false)
}

/**
 * The accesses that hold among all those to one thing: the ones given for its owner, then the ones
 * given by whoever those let share it, and so on. Two people who had shared it with each other hold
 * nothing by themselves.
 */
async function holding(
  all: readonly Access[],
  roleIn: RoleIn,
): Promise<Result<readonly Access[], Failed>> {
  const held = all.filter(({ fromAccess }) => fromAccess !== true)
  let left = all.filter(({ fromAccess }) => fromAccess === true)
  for (;;) {
    const waiting: Access[] = []
    for (const access of left) {
      const backed =
        access.givenBy === null ? ok(false) : await managesBy(held, access.givenBy, roleIn)
      if (!backed.ok) return backed
      ;(backed.value ? held : waiting).push(access)
    }
    if (waiting.length === left.length) return ok(held)
    left = waiting
  }
}

type Stores = {
  readonly access: Pick<AccessStore, 'of' | 'take' | 'givenFromAccess'>
  readonly links: Pick<LinkStore, 'of' | 'close' | 'madeFromAccess'>
  readonly orgs: Pick<OrgStore, 'viewer'>
}

/**
 * Takes back what no longer holds of the accesses to a thing, and closes the links made from them,
 * which a right given again later does not open again (ADR 0087). Whatever changes one of them calls it
 * once the change is written, so of two changes at once, the last one sees the other.
 */
export async function endWhatNoLongerHolds(
  { access, links, orgs }: Stores,
  kind: SharedKind,
  id: string,
): Promise<Result<void, Failed>> {
  const all = await access.of(kind, id)
  if (!all.ok) return all
  const held = await holding(all.value, roleNow(orgs))
  if (!held.ok) return held
  for (const one of all.value) {
    if (held.value.includes(one)) continue
    const taken = await access.take(kind, id, one.to, one.givenBy)
    if (!taken.ok) return taken
  }
  const open = isLinked(kind) ? await links.of([id]) : ok([])
  if (!open.ok) return open
  for (const link of open.value) {
    if (!link.fromAccess) continue
    const backed = await managesBy(held.value, link.madeBy, roleNow(orgs))
    if (!backed.ok) return backed
    if (backed.value) continue
    const closed = await links.close(link.id)
    if (!closed.ok) return closed
  }
  return ok(undefined)
}

/** What the person shared from an access of theirs, by name or by a link; a thing may come twice. */
async function sharedFurther(
  { access, links }: Stores,
  personId: string,
): Promise<Result<readonly { readonly kind: SharedKind; readonly id: string }[], Failed>> {
  const [given, opened] = [
    await access.givenFromAccess(personId),
    await links.madeFromAccess(personId),
  ]
  if (!given.ok) return given
  return opened.ok ? ok([...given.value, ...opened.value]) : opened
}

/** The same, for every thing the person had shared from an access of theirs. */
export async function endWhatTheyShared(
  stores: Stores,
  personId: string,
): Promise<Result<void, Failed>> {
  const given = await sharedFurther(stores, personId)
  if (!given.ok) return given
  for (const { kind, id } of given.value) {
    const ended = await endWhatNoLongerHolds(stores, kind, id)
    if (!ended.ok) return ended
  }
  return ok(undefined)
}

/**
 * Ends everything the person had shared from an access of theirs, whether they still have it or
 * not: the storage forgets who gave what as it forgets them.
 */
export async function forgetWhatTheyShared(
  stores: Stores,
  personId: string,
): Promise<Result<void, Failed>> {
  const given = await sharedFurther(stores, personId)
  if (!given.ok) return given
  for (const { kind, id } of given.value) {
    const all = await stores.access.of(kind, id)
    if (!all.ok) return all
    for (const { to, givenBy, fromAccess } of all.value) {
      if (givenBy !== personId || fromAccess !== true) continue
      const taken = await stores.access.take(kind, id, to, personId)
      if (!taken.ok) return taken
    }
    const ended = await endWhatNoLongerHolds(stores, kind, id)
    if (!ended.ok) return ended
  }
  return ok(undefined)
}

/**
 * `ports`, where a change of someone's role in an organization ends what they had shared from what
 * the organization gave them, whichever way the change came: the settings, a directory, or an
 * account that is erased.
 */
export function endingShares<
  P extends {
    readonly orgs: OrgStore
    readonly access: AccessStore
    readonly links: LinkStore
  },
>(ports: P): P {
  const { orgs } = ports
  const ending =
    <A extends readonly unknown[], R extends Result<unknown, Failed>>(
      change: (...args: A) => Promise<R>,
      whose: (...args: A) => string,
    ) =>
    async (...args: A) => {
      // What a role that ended by itself had let them share ends before another one covers it.
      const before = await endWhatTheyShared(ports, whose(...args))
      if (!before.ok) return unavailable(before.failure)
      const changed = await change(...args)
      if (!changed.ok) return changed
      const after = await endWhatTheyShared(ports, whose(...args))
      return after.ok ? changed : unavailable(after.failure)
    }
  return {
    ...ports,
    orgs: {
      ...orgs,
      setMember: ending(orgs.setMember, (_, { personId }) => personId),
      removeMember: ending(orgs.removeMember, (_, personId) => personId),
      setTemporaryRole: ending(orgs.setTemporaryRole, ({ personId }) => personId),
    },
  }
}

const unavailable = (cause: unknown) =>
  ({ ok: false, failure: { _tag: 'StorageUnavailable', cause } }) as const
