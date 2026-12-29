// What pays for what each access to a room lets someone ask (ADR 0089). Only the owner of the room
// says it, on what they give; whatever is shared further from there stays paid the same way, however
// many shares or links are in between.

import { type Access, managesBy, type PaidBy, type RoleIn } from '../authz/port.ts'
import { ok, type Result } from '../result.ts'

type Failed = { readonly _tag: string }

/** What pays for what someone asks in a room: a bank, or `key` for whoever the room belongs to. */
export type Chosen = PaidBy | 'key'

/** Nothing says what pays, while a bank was chosen for someone there: no key takes its place. */
const NOTHING: PaidBy = { bankId: null }

/** What pays for each of `all`, the accesses to one room of `owner`, in their order. */
export async function payersOf(
  all: readonly Access[],
  owner: string,
  roleIn: RoleIn,
): Promise<Result<readonly Chosen[], Failed>> {
  const unbanked = all.every(({ paidBy }) => paidBy === undefined)
  if (unbanked && all.every(({ fromAccess }) => fromAccess !== true))
    return ok(all.map(() => 'key'))
  const payers = new Map<Access, Chosen>()
  for (const access of all)
    if (access.givenBy === owner || (access.givenBy === null && access.fromAccess !== true))
      payers.set(access, access.paidBy ?? 'key')
  // Whoever has the key of the owner to share is known first: they may give it further.
  for (const keyed of [true, false])
    for (let found = true; found;) {
      found = false
      const known = [...payers].filter(([, payer]) => (payer === 'key') === keyed)
      for (const access of all) {
        if (payers.has(access) || access.givenBy === null) continue
        for (const [from, payer] of known) {
          const manages = await managesBy([from], access.givenBy, roleIn)
          if (!manages.ok) return manages
          if (!manages.value) continue
          payers.set(access, payer)
          found = true
          break
        }
      }
    }
  // What was shared from an access that is no more is about to end: a bank may have paid for that
  // access, which nothing says any longer.
  return ok(
    all.map(
      (access) => payers.get(access) ?? (unbanked && access.fromAccess !== true ? 'key' : NOTHING),
    ),
  )
}
