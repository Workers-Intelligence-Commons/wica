import { expect, test } from 'bun:test'
import { createCollection } from '@tanstack/db'
import type { StreamEvent } from '../src/sync/follower.ts'
import { streamCollectionOptions } from '../src/sync/collection.ts'
import type { Json } from '../src/sync/protocol.ts'

const ignore = () => {}

type Agent = { id: string; name: string }

test('a stream collection holds a row per entry, through reloads, changes and a lost right', async () => {
  let emit: (event: StreamEvent) => void = ignore
  let closed = false
  const collection = createCollection(
    streamCollectionOptions<Agent>({
      id: 'agents',
      follow(onEvent) {
        emit = onEvent
        return { close: () => void (closed = true) }
      },
      toRow: (key, value: Json) => ({ id: key, name: String((value as { name: string }).name) }),
      getKey: (row) => row.id,
    }),
  )
  const rows = () =>
    collection.toArray
      .map(({ id, name }) => ({ id, name }))
      .toSorted((a, b) => a.id.localeCompare(b.id))

  const ready = collection.preload()
  emit({
    type: 'reset',
    entries: new Map([
      ['a1', { name: 'Ada' }],
      ['a2', { name: 'Bo' }],
    ]),
  })
  await ready
  expect(rows()).toEqual([
    { id: 'a1', name: 'Ada' },
    { id: 'a2', name: 'Bo' },
  ])

  emit({
    type: 'changes',
    changes: [
      { position: 3, key: 'a1', op: 'put', value: { name: 'Ada Lovelace' }, existed: true },
      { position: 4, key: 'a2', op: 'delete', existed: true },
      { position: 5, key: 'a3', op: 'put', value: { name: 'Cy' }, existed: false },
      { position: 6, key: 'never', op: 'delete', existed: false },
    ],
  })
  expect(rows()).toEqual([
    { id: 'a1', name: 'Ada Lovelace' },
    { id: 'a3', name: 'Cy' },
  ])

  // A reload replaces every row, as does the empty reset that follows a lost right.
  emit({ type: 'reset', entries: new Map([['a9', { name: 'Zed' }]]) })
  expect(rows()).toEqual([{ id: 'a9', name: 'Zed' }])
  emit({ type: 'reset', entries: new Map() })
  expect(rows()).toEqual([])

  await collection.cleanup()
  expect(closed).toBe(true)
})
