// The limit an administrator sets on the files of each person (ADR 0110), over each way Wica is
// deployed: several files sent at once never pass it together, whoever sends them, and only the person
// reads what they use.

import { afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { toolsFromPromise, type ToolSpec } from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { asPerson } from '../../src/authz/port.ts'
import { DEFAULT_SETTINGS } from '../../src/settings/settings.ts'
import { share } from '../share.ts'
import {
  spendingWorlds,
  type SpendingWorld,
  warmUp,
  WARM_UP_MS,
} from '../fixtures/spending-world.ts'
import { arrive } from '../fixtures/signed-in.ts'
import { whole } from '../fixtures/whole-wica.ts'

setDefaultTimeout(60_000)
beforeAll(warmUp, WARM_UP_MS)

let t: SpendingWorld

const KB = 1000
const sends = async (person: string, room: string, size: number) => {
  const { status, text } = await t.sends(
    person,
    `/api/conversations/${room}/files?name=plan.png`,
    new Uint8Array(size),
    'image/png',
  )
  return { status, ...(JSON.parse(text) as { id?: string; error?: string; reason?: string }) }
}
const space = async (person: string) =>
  ((await t.as(person, 'GET', '/api/me/files')).body as { space: unknown }).space
const limit = async (personFilesMb: number | null) =>
  expect(
    (await t.as('ada', 'PUT', '/api/admin/instance/settings/limits', { personFilesMb })).status,
  ).toBeLessThan(300)

const start = async (
  world: (typeof spendingWorlds)[keyof typeof spendingWorlds],
  personFilesMb?: number,
) => {
  t = await world(
    personFilesMb === undefined
      ? {}
      : { settings: { limits: { ...DEFAULT_SETTINGS.limits, personFilesMb } } },
  )
}

for (const [name, world] of Object.entries(spendingWorlds))
  describe(name, () => {
    afterEach(() => t.close())

    test('of several files sent at once, only those that fit together are kept', async () => {
      await start(world, 1)
      const { id: other } = (await t.as('ada', 'POST', '/api/agents', { name: 'Recipes' }))
        .body as {
        id: string
      }
      // They go to two rooms of the same person, whose files count together.
      const sent = await Promise.all(
        [t.agent, other, t.agent, other, t.agent, other].map((room) =>
          sends('ada', room, 300 * KB),
        ),
      )
      expect(sent.filter(({ status }) => status === 201)).toHaveLength(3)
      for (const { error, reason } of sent.filter(({ status }) => status !== 201)) {
        expect(error).toBe('FilesFull')
        expect(reason).toContain('1 MB for each person')
      }
      expect(await space('ada')).toEqual({ used: 900 * KB, most: 1000 * KB })
      const kept = await Promise.all(
        [t.agent, other].map(
          async (room) =>
            (
              (await t.as('ada', 'GET', `/api/conversations/${room}/files`)).body as {
                files: unknown[]
              }
            ).files.length,
        ),
      )
      expect(kept[0]! + kept[1]!).toBe(3)
      // Exactly what is left fits, and nothing after.
      expect((await sends('ada', t.agent, 100 * KB)).status).toBe(201)
      expect((await sends('ada', t.agent, 1)).error).toBe('FilesFull')
      // Someone else has room of their own.
      expect(await space('bob')).toEqual({ used: 0, most: 1000 * KB })
    })

    test('someone else who adds a file reads that its owner has no room, and not what they use', async () => {
      await start(world, 1)
      await share(t.ports, 'ada', 'agent', t.agent)
      expect((await sends('ada', t.agent, 600 * KB)).status).toBe(201)
      const [hers, his] = await Promise.all([
        sends('ada', t.agent, 600 * KB),
        sends('bob', t.agent, 600 * KB),
      ])
      expect([hers.error, his.error]).toEqual(['FilesFull', 'FilesFull'])
      expect(hers.reason).toMatch(/\d MB/u)
      expect(his.reason).not.toMatch(/\d/u)
      // What Bob adds there is Ada's.
      expect((await sends('bob', t.agent, 400 * KB)).status).toBe(201)
      expect(await space('ada')).toEqual({ used: 1000 * KB, most: 1000 * KB })
      expect(await space('bob')).toEqual({ used: 0, most: 1000 * KB })
    })

    test('nothing is counted without a limit, a lower one erases nothing, and erasing makes room', async () => {
      await start(world)
      const first = await sends('ada', t.agent, 900 * KB)
      const second = await sends('ada', t.agent, 900 * KB)
      expect([first.status, second.status]).toEqual([201, 201])
      expect(await space('ada')).toBeNull()
      await limit(1)
      expect(await space('ada')).toEqual({ used: 1800 * KB, most: 1000 * KB })
      expect((await sends('ada', t.agent, 1)).error).toBe('FilesFull')
      for (const { id } of [first, second])
        expect((await t.as('ada', 'DELETE', `/api/files/${id}`)).status).toBe(204)
      expect(await space('ada')).toEqual({ used: 0, most: 1000 * KB })
      expect((await sends('ada', t.agent, 900 * KB)).status).toBe(201)
      await limit(null)
      expect((await sends('ada', t.agent, 900 * KB)).status).toBe(201)
    })
  })

test('a file a call returned gives its place to words once it does not fit, and the turn goes on', async () => {
  const draw: ToolSpec = {
    name: 'plans__draw',
    description: 'Draws a plan.',
    inputSchema: { type: 'object' },
    modes: ['awaited'],
    annotations: { readOnlyHint: true },
  }
  const wica = await whole({
    script: ({ view }) =>
      view.at(-1)?.kind === 'message' ? callTool('draw-1', draw.name, {}) : reply('Here it is.'),
    tools: toolsFromPromise({
      list: () => [draw],
      run: async () => ({
        type: 'done',
        output: [
          {
            type: 'file',
            uri: `data:image/png;base64,${btoa('a plan')}`,
            mediaType: 'image/png',
            sha256: 'x',
          },
        ],
      }),
    }),
  })
  try {
    const ada = asPerson('ada')
    const calls = async (service: string, input: object) =>
      expect(await wica.wica.services.byPerson(ada, service, input as never)).not.toHaveProperty(
        'error',
      )
    await calls('set_server_limits', { personFilesMb: 1 })
    await wica.ports.permissions.set({ kind: 'person', personId: 'ada' }, {}, 'yolo')
    const sent = await wica.wica.app.request(
      `/api/conversations/${wica.agent}/files?name=big.png`,
      {
        method: 'POST',
        headers: {
          ...(await arrive(wica.ports.auth, 'ada')),
          'content-type': 'image/png',
          'content-length': '999998',
          origin: 'http://localhost',
        },
        body: new Uint8Array(999_998),
      },
    )
    expect(sent.status).toBe(201)
    await calls('send_to_conversation', { conversation: wica.agent, text: 'Draw it.' })
    await wica.settle()
    const items = await wica.itemsOf(wica.agent)
    const result = JSON.stringify(items.find(({ kind }) => kind === 'tool_result'))
    expect(result).toContain('Wica did not keep it')
    // Whoever reads the conversation reads this, and not what the person uses.
    expect(result).not.toContain('999998')
    expect(items.at(-1)).toMatchObject({ kind: 'text', text: 'Here it is.' })
  } finally {
    await wica.close()
  }
})
