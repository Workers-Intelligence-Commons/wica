import type { SharedKind } from '../src/access-rows.ts'
import type { AccessStore } from '../src/authz/port.ts'

/** The organization, or everyone on this Wica, as an access names them. */
const circle = (organizationId?: string) =>
  organizationId === undefined
    ? ({ kind: 'everyone' } as const)
    : ({ kind: 'organization', organizationId } as const)

/** Has `by` share their thing for use with the members of an organization, or with everyone. */
export async function share(
  { access }: { readonly access: Pick<AccessStore, 'give'> },
  by: string,
  kind: SharedKind,
  id: string,
  organizationId?: string,
): Promise<void> {
  const to = circle(organizationId)
  const given = await access.give(kind, id, {
    to,
    level: 'use',
    givenBy: by,
    givenAt: new Date(0),
  })
  if (!given.ok) throw new Error('it was not shared')
}

/** Takes it back from them. */
export async function keepAlone(
  { access }: { readonly access: Pick<AccessStore, 'take'> },
  kind: SharedKind,
  id: string,
  organizationId?: string,
): Promise<void> {
  const taken = await access.take(kind, id, circle(organizationId))
  if (!taken.ok) throw new Error('it was not taken back')
}
