// A real machine with its files in a temporary home, and what pairs it with a real server and runs
// it. Nothing here reaches outside this computer.

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Suite } from '@workers-intelligence-commons/wica-core/protocol/suites'
import type { TestWica } from '../../../core/test/fixtures/wica-for-machines.ts'
import {
  keyStores,
  machinePaths,
  pair,
  type ConnectionEvent,
  type RunningMachine,
  startMachine,
} from '../../src/index.ts'

export type TestMachine = Awaited<ReturnType<typeof makeMachine>>

/** A machine's home: its settings, a work folder it exposes, and its paths. */
export async function makeMachine(settings: (work: string) => unknown) {
  const home = await mkdtemp(join(tmpdir(), 'wica-machine-'))
  const work = join(home, 'work')
  await mkdir(work)
  const env = { XDG_CONFIG_HOME: join(home, 'config'), XDG_STATE_HOME: join(home, 'state') }
  const paths = machinePaths(env, home)
  await mkdir(join(home, 'config', 'wica'), { recursive: true })
  await writeFile(paths.settings, JSON.stringify(settings(work)))
  return {
    home,
    work,
    env,
    paths,
    stores: keyStores(paths.keys, null),
    remove: () => rm(home, { recursive: true, force: true }),
  }
}

export const description = {
  os: 'linux',
  arch: 'x64',
  release: 'test',
  hostname: 'test-machine',
  programs: ['git'],
}

/** Pairs `machine` with `wica`, approving the code as `person` as soon as it shows. */
export async function pairMachine(
  wica: TestWica,
  machine: TestMachine,
  suites: readonly Suite[],
  person = 'ada',
) {
  let approval: Promise<unknown> = Promise.resolve()
  const paired = await pair({
    wica: wica.url,
    name: 'laptop',
    description,
    suites,
    keyStores: machine.stores.preferred,
    statePath: machine.paths.state,
    show: ({ code }) => {
      approval = wica.approve(code, person)
    },
    pollMs: 20,
  })
  await approval
  if (!paired.ok) throw new Error(`pairing failed: ${paired.failure._tag}`)
  return paired.value
}

/** Starts a paired machine and returns it with its events, once `until` saw an event. */
export async function runMachine(
  machine: TestMachine,
  suites: readonly Suite[],
  until: (event: ConnectionEvent) => boolean = (e) => e.type === 'connected',
) {
  const events: ConnectionEvent[] = []
  const waiters = new Set<{ test: (e: ConnectionEvent) => boolean; resolve: () => void }>()
  const started = await startMachine({
    env: machine.env,
    home: machine.home,
    suites,
    keychain: null,
    onEvent: (event) => {
      events.push(event)
      for (const waiter of waiters) {
        if (waiter.test(event)) {
          waiters.delete(waiter)
          waiter.resolve()
        }
      }
    },
  })
  if (!started.ok) throw new Error(`the machine did not start: ${started.failure._tag}`)
  /** Resolves at the next event that passes `test`, or at once if one already did since `from`. */
  const next = (test: (e: ConnectionEvent) => boolean, from = 0) =>
    events.slice(from).some(test)
      ? Promise.resolve()
      : new Promise<void>((resolve) => waiters.add({ test, resolve }))
  await next(until)
  return { running: started.value as RunningMachine, events, next }
}

/** The tag of the failure a machine's tool reported, if any. */
export const failureOf = (result: { readonly [key: string]: unknown }): unknown =>
  (result['_meta'] as Record<string, unknown> | undefined)?.['wica/failure']

export const textOf = (result: { content: unknown[] }): string =>
  result.content.map((c) => (c as { text?: string }).text ?? '').join('')
