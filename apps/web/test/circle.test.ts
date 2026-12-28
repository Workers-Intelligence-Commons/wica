// Choosing who can use a service, a machine or a skill gives and takes the accesses to it, which are
// the one place that says who has it (ADR 0082).

import { expect, test } from 'bun:test'
import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import type { AccessView, SharedWithView } from '@workers-intelligence-commons/wica-client/api'
import { shareWithCircle } from '../src/settings/circle.ts'

const everyone = { kind: 'everyone' } as const
const acme = { kind: 'organization', id: 'acme' } as const
const beta = { kind: 'organization', id: 'beta' } as const
const bob = { kind: 'person', id: 'bob' } as const

const name = (it: SharedWithView) => ('id' in it ? it.id : it.kind)

/** What is done to a thing shared as `held` when `choice` is saved, `fails` being refused. */
async function saving(
  held: readonly (readonly [SharedWithView, AccessView['level']])[],
  choice: Parameters<typeof shareWithCircle>[3],
  fails?: 'take',
) {
  const did: string[] = []
  const client = {
    access: async () => ({
      ok: true,
      value: {
        name: 'garden',
        access: held.map(([to, level]) => ({ with: to, level, by: null, since: '' })),
      },
    }),
    takeAccess: async (_kind: string, _id: string, body: { with: SharedWithView }) => {
      did.push(`take ${name(body.with)}`)
      return fails === 'take'
        ? { ok: false, failure: { _tag: 'StorageUnavailable' } }
        : { ok: true, value: undefined }
    },
    giveAccess: async (
      _kind: string,
      _id: string,
      body: { with: SharedWithView; level: string },
    ) => {
      did.push(`give ${name(body.with)} ${body.level}`)
      return { ok: true, value: undefined }
    },
  } as unknown as WicaClient
  const { ok } = await shareWithCircle(client, 'connector', 'c1', choice)
  return { ok, did }
}

const ALONE = { level: 'private' } as const
const TO_ACME = { level: 'organization', organizationId: 'acme' } as const

test('one circle takes the place of the others, which end first', async () => {
  expect(
    await saving(
      [
        [everyone, 'use'],
        [beta, 'see'],
      ],
      TO_ACME,
    ),
  ).toEqual({
    ok: true,
    did: ['take everyone', 'take beta', 'give acme use'],
  })
  expect(await saving([[acme, 'manage']], { level: 'instance' })).toEqual({
    ok: true,
    did: ['take acme', 'give everyone use'],
  })
})

test('a circle several people shared it with loses it once', async () => {
  const shared = [
    [acme, 'use'],
    [acme, 'manage'],
  ] as const
  expect(await saving(shared, ALONE)).toEqual({ ok: true, did: ['take acme'] })
})

test('someone named one by one keeps their access', async () => {
  expect(
    await saving(
      [
        [acme, 'use'],
        [bob, 'manage'],
      ],
      ALONE,
    ),
  ).toEqual({
    ok: true,
    did: ['take acme'],
  })
})

test('a circle that already uses the thing keeps what it has, and one that only sees it gets more', async () => {
  expect(await saving([[acme, 'manage']], TO_ACME)).toEqual({ ok: true, did: [] })
  expect(await saving([[acme, 'see']], TO_ACME)).toEqual({ ok: true, did: ['give acme use'] })
})

test('nobody more has the thing when one of the others cannot be taken back', async () => {
  expect(await saving([[everyone, 'use']], TO_ACME, 'take')).toEqual({
    ok: false,
    did: ['take everyone'],
  })
})
