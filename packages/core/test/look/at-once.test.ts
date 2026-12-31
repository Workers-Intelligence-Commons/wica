// An image hung while the same wall lets go of it (ADR 0108), on each database: the one request
// comes at every moment of the other, and no look ever names a file that is gone.

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { asPerson } from '../../src/authz/port.ts'
import { createFiles } from '../../src/files/files.ts'
import { UNDO_MAX } from '../../src/look/look.ts'
import { picturesOf } from '../../src/look/port.ts'
import { Refusal } from '../../src/services/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

setDefaultTimeout(120_000)
let t: Whole
afterEach(() => t.close())

const does = (service: string, input: object) =>
  t.wica.services.byPerson(asPerson('ada'), service, input as never)
const files = () => createFiles({ ...t.store, records: t.ports.files, now: t.now })
const bytes = (words: string) =>
  new Blob([words]).stream() as ReadableStream<Uint8Array<ArrayBuffer>>

const WALLS = ['red', 'paper'] as const
/** A room whose next change lets go of the image it returns, which no one can go back to then. */
async function letting() {
  const made = await t.wica.agents.create('ada', { name: crypto.randomUUID() })
  if (!made.ok) throw new Error('no agent')
  const agent = made.value.id
  const added = await files().add(
    {
      person: 'ada',
      conversationId: agent,
      origin: 'person',
      name: 'cat.png',
      mediaType: 'image/png',
      size: 5,
    },
    bytes('a cat'),
  )
  if (!added.ok) throw new Error('no file')
  const file = added.value.id
  await does('hang_picture', { agent, file })
  await does('take_down_picture', { agent })
  for (let n = 1; n < UNDO_MAX; n++)
    await does('decorate_room', { agent, wall: WALLS[(n + 1) % 2] })
  return { agent, file }
}
/** Runs `outer`, with `inner` whole at its `at`th use of what it reads or writes; whether it came. */
async function meeting(at: number, outer: () => Promise<unknown>, inner: () => Promise<unknown>) {
  let uses = 0
  let came = false
  const real = { ...t.ports.files }
  const people = t.ports.auth.people
  const get = people.get
  const met = async () => {
    if (came || uses++ !== at) return
    came = true
    await inner()
  }
  Object.assign(t.ports.files, {
    get: async (...given: Parameters<typeof real.get>) => (await met(), real.get(...given)),
    move: async (...given: Parameters<typeof real.move>) => (await met(), real.move(...given)),
    remove: async (...given: Parameters<typeof real.remove>) => (
      await met(),
      real.remove(...given)
    ),
  })
  Object.assign(people, {
    get: async (...given: Parameters<typeof get>) => (await met(), get.call(people, ...given)),
  })
  await outer()
  Object.assign(t.ports.files, real)
  Object.assign(people, { get })
  return came
}

for (const on of ['sqlite', 'postgres'] as const)
  describe(on, () => {
    test.each(['the hanging comes in the letting go', 'the letting go comes in the hanging'])(
      '%s, at any moment',
      async (order) => {
        t = await whole({ on })
        let met = 0
        for (let at = 0; ; at++) {
          const { agent, file } = await letting()
          let hung: unknown
          const hangs = async () => void (hung = await does('hang_picture', { agent, file }))
          const lets = () => does('dress_crab', { agent, hat: 'beret' })
          const came = await (order.startsWith('the hanging')
            ? meeting(at, lets, hangs)
            : meeting(at, hangs, lets))
          if (!came) break
          met++
          const found = await t.wica.agents.find(agent)
          const look = found.ok ? (found.value?.look ?? null) : null
          for (const id of picturesOf(look)) {
            const kept = await files().find(id)
            expect([at, kept.ok && kept.value !== null]).toEqual([at, true])
            const read = kept.ok && kept.value ? await files().open(kept.value) : null
            expect([at, read?.ok && read.value !== null]).toEqual([at, true])
          }
          // It hangs, or the person is told that it is not there any more.
          if (hung instanceof Refusal) expect([at, hung.error]).toEqual([at, 'UnknownFile'])
          else expect([at, look?.now.room.picture !== null]).toEqual([at, true])
        }
        expect(met).toBeGreaterThan(3)
      },
    )
  })
