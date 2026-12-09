// The state a machine writes for itself, and the one rename it keeps from the old name (ADR 0025).

import { afterAll, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readState, writeState } from '../src/config/state.ts'

const created: string[] = []
const tempState = async () => {
  const folder = await mkdtemp(join(tmpdir(), 'wica-state-'))
  created.push(folder)
  return join(folder, 'state.json')
}
afterAll(async () => {
  for (const folder of created) await rm(folder, { recursive: true, force: true })
})

const key = { store: 'file', id: 'k1', suite: 'ed25519' } as const

test('a state under the old name moves its server field to wica once, and reads after', async () => {
  const path = await tempState()
  const old = { hub: 'https://wica.example', machineId: 'm1', key }
  await Bun.write(path, JSON.stringify(old))
  const state = await readState(path)
  expect(state).toEqual({
    ok: true,
    value: { wica: 'https://wica.example', machineId: 'm1', key },
  })
  // The file holds the new field now, so the next start reads it without moving anything.
  const written = JSON.parse(await readFile(path, 'utf8'))
  expect(written).toEqual({ wica: 'https://wica.example', machineId: 'm1', key })
  expect(await readState(path)).toEqual({
    ok: true,
    value: { wica: 'https://wica.example', machineId: 'm1', key },
  })
})

test('a state already under the new name reads as it is, and its old field does not win', async () => {
  const path = await tempState()
  const state = { wica: 'https://wica.example', machineId: 'm1', key }
  await writeState(path, state)
  expect(await readState(path)).toEqual({ ok: true, value: state })
  // A stray old field beside a valid new one is ignored, not trusted.
  const raw = JSON.parse(await readFile(path, 'utf8'))
  await Bun.write(path, JSON.stringify({ ...raw, hub: 'https://old.example' }))
  expect(await readState(path)).toEqual({ ok: true, value: state })
})

test('a state that is not one is refused, whether it names hub or not', async () => {
  const path = await tempState()
  await Bun.write(path, '{ not json')
  const notJson = await readState(path)
  expect(notJson.ok).toBe(false)
  if (!notJson.ok) expect(notJson.failure._tag).toBe('StateInvalid')
  await Bun.write(path, JSON.stringify({ hub: 'https://wica.example' }))
  const halfState = await readState(path)
  expect(halfState.ok).toBe(false)
  if (!halfState.ok) expect(halfState.failure._tag).toBe('StateInvalid')
})
