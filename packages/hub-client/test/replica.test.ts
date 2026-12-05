// The replica rules the simulation reaches too rarely to protect on its own.
import { describe, expect, test } from 'bun:test'
import { Replica } from '../src/sync/replica.ts'

const reload = (
  attempt: number,
  head: number,
  entries: { key: string; value: string }[],
  part = 0,
  parts = 1,
) => ({ t: 'reload', attempt, head, part, parts, entries }) as const

describe('Replica', () => {
  test('a stale copy of a reload, arriving after later changes, does not move it back', () => {
    const replica = new Replica()
    replica.reload(reload(1, 2, [{ key: 'a', value: 'old' }]))
    replica.apply([{ position: 3, key: 'a', op: 'put', value: 'new' }])
    expect(replica.reload(reload(1, 2, [{ key: 'a', value: 'old' }]))).toEqual({ kind: 'none' })
    expect(replica.position).toBe(3)
    expect([...replica.entries]).toEqual([['a', 'new']])
  })

  test('the first reload of an opening may go back, when the hub holds less than the client', () => {
    const replica = new Replica()
    replica.restore({ position: 9, entries: [{ key: 'gone', value: 1 }] })
    expect(replica.reload(reload(1, 4, [{ key: 'a', value: 'x' }]))).toEqual({ kind: 'reset' })
    expect(replica.position).toBe(4)
    expect([...replica.entries]).toEqual([['a', 'x']])
  })

  test('a reload in parts applies once all have come, in any order and with copies', () => {
    const replica = new Replica()
    expect(replica.reload(reload(1, 5, [{ key: 'c', value: '3' }], 2, 3)).kind).toBe('none')
    expect(replica.reload(reload(1, 5, [{ key: 'a', value: '1' }], 0, 3)).kind).toBe('none')
    expect(replica.reload(reload(1, 5, [{ key: 'a', value: '1' }], 0, 3)).kind).toBe('none')
    expect(replica.position).toBeNull()
    expect(replica.reload(reload(1, 5, [{ key: 'b', value: '2' }], 1, 3)).kind).toBe('reset')
    expect([...replica.entries]).toEqual([
      ['a', '1'],
      ['b', '2'],
      ['c', '3'],
    ])
  })

  test('applies each change once, in order, and stops at a gap', () => {
    const replica = new Replica()
    replica.reload(reload(1, 1, [{ key: 'a', value: '1' }]))
    const outcome = replica.apply([
      { position: 1, key: 'a', op: 'put', value: 'copy' },
      { position: 2, key: 'a', op: 'delete' },
      { position: 3, key: 'b', op: 'put', value: '3' },
      { position: 5, key: 'c', op: 'put', value: '5' },
    ])
    expect(outcome).toEqual({
      kind: 'changes',
      gap: true,
      changes: [
        { position: 2, key: 'a', op: 'delete', existed: true },
        { position: 3, key: 'b', op: 'put', value: '3', existed: false },
      ],
    })
    expect(replica.position).toBe(3)
    expect([...replica.entries]).toEqual([['b', '3']])
  })

  test('live text grows from pieces in order, takes only what is new from overlaps, and drops a piece after a hole', () => {
    const replica = new Replica()
    expect(replica.addLive('c', 0, 'Hello')).toBe(true)
    expect(replica.addLive('c', 3, 'lo, wor')).toBe(true)
    expect(replica.addLive('c', 0, 'Hel')).toBe(false)
    expect(replica.addLive('c', 20, 'later')).toBe(false)
    expect(replica.live.get('c')).toBe('Hello, wor')
    expect(replica.keepLive([])).toBe(true)
    expect(replica.live.size).toBe(0)
  })
})
