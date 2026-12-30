// What a sharing that ends takes from the Wicamarades it reached (ADR 0082): a skill someone else
// wrote leaves them, with the text its person had accepted, whichever way the sharing ends.

import type { AccessStore } from '../authz/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import type { GrantStore } from './port.ts'

type Dropped = Parameters<GrantStore['dropUnshared']>[0]

const skillsAmong = (things: readonly { readonly kind: string; readonly id: string }[]) =>
  things.filter(({ kind }) => kind === 'skill').map(({ id }) => ({ skill: id }))

/** `ports`, where a skill that is no longer shared with someone leaves their Wicamarades. */
export function droppingUnshared<
  P extends {
    readonly orgs: OrgStore
    readonly access: AccessStore
    readonly grants: GrantStore
  },
>(ports: P): P {
  const { orgs, access, grants } = ports
  const ending =
    <A extends readonly unknown[], T, F extends { readonly _tag: string }>(
      change: (...args: A) => Promise<Result<T, F>>,
      lost: (value: T, ...args: A) => readonly Dropped[],
    ) =>
    async (...args: A) => {
      const changed = await change(...args)
      if (!changed.ok) return changed
      for (const one of lost(changed.value, ...args)) {
        const dropped = await grants.dropUnshared(one)
        if (!dropped.ok) return dropped
      }
      return changed
    }
  return {
    ...ports,
    orgs: {
      ...orgs,
      removeMember: ending(orgs.removeMember, (_, _organization, personId) => [{ personId }]),
    },
    access: {
      ...access,
      take: ending(access.take, (_, kind, id) => skillsAmong([{ kind, id }])),
      takeAll: ending(access.takeAll, skillsAmong),
      part: ending(access.part, skillsAmong),
    },
  }
}
