// The roles that end by themselves (ADR 0056), the same on every storage: each lies over the lasting
// role, which its store keeps untouched, so when it ends the role it replaced applies again without
// anything having to run.

import { fail, ok, type Result } from '../result.ts'
import { type Member, type OrgFailure, type OrgStore, ROLES, type Role } from './port.ts'

/** The organization of the rows about the instance's administrators. */
const INSTANCE = null

export type TemporaryRow = {
  /** `null` for the administrators of the instance. */
  readonly organizationId: string | null
  readonly personId: string
  readonly role: Role | 'administrator' | 'none'
  readonly until: Date
  /** When it was set: of those that have not ended, the last one set applies. */
  readonly setAt: Date
}

/** What each dialect keeps of the temporary roles, one per organization, person and end. */
export type TemporaryRows = {
  /** Keeps the row, in place of one with the same organization, person and end. */
  readonly put: (row: TemporaryRow) => Promise<void>
  readonly of: (personId: string) => Promise<readonly TemporaryRow[]>
  readonly within: (organizationId: string | null) => Promise<readonly TemporaryRow[]>
  readonly end: (personId: string, organizationId?: string | null) => Promise<void>
}

/** Whether a person lost their access, as whom an SSO or a directory cut; it throws without answer. */
export type LostAccess = (personId: string) => Promise<boolean>

/** The store of the lasting roles alone, which knows nothing of the temporary ones. */
export type LastingRoles = Omit<
  OrgStore,
  | 'setTemporaryRole'
  | 'endTemporaryRoles'
  | 'lastingRole'
  | 'setAside'
  | 'instanceAdminEnds'
  | 'neededIn'
>

const roleOf = (row: TemporaryRow): Role | null =>
  (ROLES as readonly string[]).includes(row.role) ? (row.role as Role) : null

const byPerson = (a: { readonly personId: string }, b: { readonly personId: string }) =>
  a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0

/** The row that applies at `at` for each person, or each organization, that has one. */
function applying(
  rows: readonly TemporaryRow[],
  at: Date,
  by: 'personId' | 'organizationId' = 'personId',
): ReadonlyMap<string | null, TemporaryRow> {
  const top = new Map<string | null, TemporaryRow>()
  for (const row of rows) {
    const other = top.get(row[by])
    if (row.until > at && (other === undefined || other.setAt < row.setAt)) top.set(row[by], row)
  }
  return top
}

/**
 * Who holds what an organization, or the instance, cannot do without: its owners, or admins. Someone
 * who lost their access holds nothing, since they cannot act.
 */
type Seats = { readonly lasting: readonly string[]; readonly over: readonly TemporaryRow[] }

const holdsSeat = ({ role }: TemporaryRow) => role === 'owner' || role === 'administrator'

function taken({ lasting, over }: Seats, at: Date): boolean {
  const top = applying(over, at)
  return lasting.some((id) => !top.has(id)) || [...top.values()].some(holdsSeat)
}

/** Whether nobody would hold the seat after the change at some moment when someone did before. */
const vacated = (before: Seats, after: Seats, now: Date): boolean =>
  [now, ...[...before.over, ...after.over].map((row) => row.until)].some(
    (at) => at >= now && taken(before, at) && !taken(after, at),
  )

/** `seats` once `personId` holds it for good, or not, with no temporary role over it. */
const settled = ({ lasting, over }: Seats, personId: string, seated: boolean): Seats => ({
  lasting: [...lasting.filter((id) => id !== personId), ...(seated ? [personId] : [])],
  over: over.filter((row) => row.personId !== personId),
})

const last = (organizationId: string | null): Result<never, OrgFailure> =>
  fail(
    organizationId === INSTANCE
      ? { _tag: 'LastAdministrator' }
      : { _tag: 'LastOwner', organizationId },
  )

/** `store`, which keeps the lasting roles, with the temporary ones of `rows` over them. */
export function withTemporaryRoles(
  store: LastingRoles,
  rows: TemporaryRows,
  now: () => Date,
  lostAccess: LostAccess = async () => false,
): OrgStore {
  /** The seats as a change about `about` sees them, who counts even when they lost their access. */
  const seatsOf = async (
    organizationId: string | null,
    about: string,
  ): Promise<Result<Seats, OrgFailure>> => {
    const all = await allSeatsOf(organizationId)
    if (!all.ok) return all
    const { lasting, over } = all.value
    const others = new Set([...lasting, ...over.map((row) => row.personId)])
    others.delete(about)
    const cut = new Set<string>()
    for (const id of others) if (await lostAccess(id)) cut.add(id)
    return ok({
      lasting: lasting.filter((id) => !cut.has(id)),
      over: over.filter((row) => !cut.has(row.personId)),
    })
  }
  const allSeatsOf = async (organizationId: string | null): Promise<Result<Seats, OrgFailure>> => {
    const over = await rows.within(organizationId)
    if (organizationId === INSTANCE) {
      const admins = await store.instanceAdmins()
      return admins.ok ? ok({ lasting: admins.value, over }) : admins
    }
    const members = await store.members(organizationId)
    if (!members.ok) return members
    const owners = members.value.filter(({ role }) => role === 'owner')
    return ok({ lasting: owners.map(({ personId }) => personId), over })
  }
  /**
   * Makes a change that leaves someone in the seat at every moment to come, or fails and changes
   * nothing. The seats are read again once it is made: two changes at once may each be fine alone,
   * and the one that finds the seat empty then takes itself back.
   */
  const keeping = async (
    organizationId: string | null,
    personId: string,
    after: (before: Seats) => Seats,
    make: () => Promise<Result<void, OrgFailure>>,
    undo: () => Promise<unknown>,
  ): Promise<Result<void, OrgFailure>> => {
    const before = await seatsOf(organizationId, personId)
    if (!before.ok) return before
    if (vacated(before.value, after(before.value), now())) return last(organizationId)
    const made = await make()
    if (!made.ok) return made
    const left = await seatsOf(organizationId, personId)
    if (!left.ok || !vacated(before.value, left.value, now())) return ok(undefined)
    await undo()
    return last(organizationId)
  }

  /** Changes the lasting role of `personId` with `make`, and ends the temporary ones over it. */
  const lastingly = async (
    organizationId: string | null,
    personId: string,
    holds: boolean,
    make: () => Promise<Result<void, OrgFailure>>,
    back: () => Promise<() => Promise<unknown>>,
  ) => {
    const over = (await rows.of(personId)).filter((row) => row.organizationId === organizationId)
    const restore = await back()
    return keeping(
      organizationId,
      personId,
      (before) => settled(before, personId, holds),
      async () => {
        const made = await make()
        if (made.ok) await rows.end(personId, organizationId)
        return made
      },
      async () => {
        await restore()
        for (const row of over) await rows.put(row)
      },
    )
  }

  const lastingRole = async (
    organizationId: string | null,
    personId: string,
  ): Promise<Result<Role | null, OrgFailure>> => {
    if (organizationId === INSTANCE) return ok(null)
    const members = await store.members(organizationId)
    if (!members.ok) return members
    return ok(members.value.find((member) => member.personId === personId)?.role ?? null)
  }
  /** Gives the person back the lasting role they have now. */
  const memberBack = (organizationId: string, personId: string) => async () => {
    const role = await lastingRole(organizationId, personId)
    return async () =>
      role.ok && role.value !== null
        ? store.setMember(organizationId, { personId, role: role.value })
        : undefined
  }

  return {
    ...store,
    setTemporaryRole: (temporary) =>
      guarded(async () => {
        const { personId, until } = temporary
        const organizationId = temporary.organizationId ?? INSTANCE
        const role =
          temporary.organizationId === null
            ? temporary.administrator
              ? 'administrator'
              : 'none'
            : (temporary.role ?? 'none')
        const others = (await rows.of(personId)).filter(
          (row) => row.organizationId === organizationId,
        )
        // Two set within one millisecond keep their order.
        const setAt = new Date(
          Math.max(now().getTime(), ...others.map((row) => row.setAt.getTime() + 1)),
        )
        const row = { organizationId, personId, role, until, setAt } as const
        return keeping(
          organizationId,
          personId,
          ({ lasting, over }) => ({ lasting, over: [...over, row] }),
          async () => {
            await rows.put(row)
            return ok(undefined)
          },
          async () => {
            await rows.end(personId, organizationId)
            for (const other of others) await rows.put(other)
          },
        )
      }),
    lastingRole: (organizationId, personId) => guarded(() => lastingRole(organizationId, personId)),
    endTemporaryRoles: (personId) =>
      guarded(async () => {
        await rows.end(personId)
        return ok(undefined)
      }),
    neededIn: (personId) =>
      guarded(async () => {
        const viewer = await store.viewer(personId)
        if (!viewer.ok) return viewer
        const over = (await rows.of(personId)).map((row) => row.organizationId)
        const needed: (string | null)[] = []
        for (const id of new Set([...viewer.value.organizations.keys(), ...over, INSTANCE])) {
          const seats = await seatsOf(id, personId)
          if (!seats.ok) return seats
          if (vacated(seats.value, settled(seats.value, personId, false), now())) needed.push(id)
        }
        return ok({
          organizations: needed.filter((id): id is string => id !== INSTANCE).toSorted(),
          instance: needed.includes(INSTANCE),
        })
      }),
    setMember: (organizationId, member) =>
      guarded(() =>
        lastingly(
          organizationId,
          member.personId,
          member.role === 'owner',
          () => store.setMember(organizationId, member),
          memberBack(organizationId, member.personId),
        ),
      ),
    removeMember: (organizationId, personId) =>
      guarded(async () => {
        const found = await store.organization(organizationId)
        // Nobody belongs to an organization that does not exist.
        if (found.ok && found.value === null) return ok(undefined)
        return lastingly(
          organizationId,
          personId,
          false,
          () => store.removeMember(organizationId, personId),
          memberBack(organizationId, personId),
        )
      }),
    setInstanceAdmin: (personId, admin) =>
      guarded(() =>
        lastingly(
          INSTANCE,
          personId,
          admin,
          () => store.setInstanceAdmin(personId, admin),
          async () => {
            const admins = await store.instanceAdmins()
            const was = admins.ok && admins.value.includes(personId)
            return async () => (was ? store.setInstanceAdmin(personId, true) : undefined)
          },
        ),
      ),
    forgetInstanceAdmin: (personId) =>
      guarded(async () => {
        const forgotten = await store.forgetInstanceAdmin(personId)
        if (forgotten.ok) await rows.end(personId, INSTANCE)
        return forgotten
      }),
    members: (organizationId) =>
      guarded(async () => {
        const lasting = await store.members(organizationId)
        if (!lasting.ok) return lasting
        const over = applying(await rows.within(organizationId), now())
        if (over.size === 0) return lasting
        const members = new Map<string, Member>(lasting.value.map((m) => [m.personId, m]))
        for (const row of over.values()) {
          const role = roleOf(row)
          if (role === null) members.delete(row.personId)
          else members.set(row.personId, { personId: row.personId, role, until: row.until })
        }
        return ok([...members.values()].toSorted(byPerson))
      }),
    instanceAdmins: () =>
      guarded(async () => {
        const lasting = await store.instanceAdmins()
        if (!lasting.ok) return lasting
        const admins = new Set(lasting.value)
        for (const { personId, role } of applying(await rows.within(INSTANCE), now()).values())
          if (role === 'administrator') admins.add(personId)
          else admins.delete(personId)
        return ok([...admins].toSorted())
      }),
    setAside: (organizationId) =>
      guarded(async () => {
        const over = applying(await rows.within(organizationId), now())
        return ok(
          [...over.values()]
            .filter((row) => roleOf(row) === null)
            .map(({ personId, until }) => ({ personId, until }))
            .toSorted(byPerson),
        )
      }),
    instanceAdminEnds: () =>
      guarded(async () => {
        const over = applying(await rows.within(INSTANCE), now())
        return ok(
          [...over.values()]
            .map(({ personId, role, until }) => ({
              personId,
              administrator: role === 'administrator',
              until,
            }))
            .toSorted(byPerson),
        )
      }),
    viewer: (personId) =>
      guarded(async () => {
        const lasting = await store.viewer(personId)
        if (!lasting.ok) return lasting
        const over = applying(await rows.of(personId), now(), 'organizationId')
        if (over.size === 0) return lasting
        const organizations = new Map(lasting.value.organizations)
        let { instanceAdmin } = lasting.value
        for (const row of over.values()) {
          const role = roleOf(row)
          if (row.organizationId === INSTANCE) instanceAdmin = row.role === 'administrator'
          else if (role === null) organizations.delete(row.organizationId)
          else organizations.set(row.organizationId, role)
        }
        return ok({ personId, instanceAdmin, organizations })
      }),
  }
}

/** Runs against the storage, turning what it throws into the failure of every store. */
async function guarded<A>(
  run: () => Promise<Result<A, OrgFailure>>,
): Promise<Result<A, OrgFailure>> {
  try {
    return await run()
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}
