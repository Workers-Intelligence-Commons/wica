// What the tests of the command line share: a real server on the loopback, and a computer with a
// temporary home whose keys stay in files.

import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { webSuites } from '@workers-intelligence-commons/wica-core/protocol/suites'
import { startWica, type TestWica } from '../../../packages/core/test/fixtures/wica-for-machines.ts'
import type { Computer } from '../src/commands.ts'
import { cliPaths } from '../src/paths.ts'
import type { Startup } from '../src/startup/index.ts'

export type { TestWica }

const cleanups: (() => Promise<unknown>)[] = []
export const cleanup = (what: () => Promise<unknown>) => cleanups.push(what)
export async function cleanAll() {
  for (const each of cleanups.splice(0).toReversed()) await each()
}

export const never = new Promise<void>(() => {})

export async function wica(): Promise<TestWica> {
  const started = await startWica({ suites: webSuites })
  cleanup(started.stop)
  return started
}

/** What starts programs with the computer, for a test: it starts none, and remembers its state. */
export function fakeStartup(first: 'on' | 'off' | 'unavailable' = 'unavailable'): Startup {
  let state = first
  return {
    state: async () => state,
    on: async () => ((state = 'on'), { ok: true, note: null }),
    off: async () => ((state = 'off'), { ok: true, note: null }),
  }
}

/** A computer with nothing of Wica on it, and two folders in its home. */
export async function computer(options: Partial<Computer> = {}): Promise<Computer> {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'wica-computer-')))
  cleanup(() => rm(home, { recursive: true, force: true }))
  await mkdir(join(home, 'projects'))
  await mkdir(join(home, 'letters'))
  const env = { XDG_CONFIG_HOME: join(home, 'config'), XDG_STATE_HOME: join(home, 'state') }
  return {
    paths: cliPaths(env, home),
    env,
    home,
    keychain: null,
    startup: fakeStartup(),
    ...options,
  }
}

/** What a command printed, and a way to wait for a line. */
export function screen() {
  const lines: string[] = []
  return {
    lines,
    log: (line: string) => void lines.push(line),
    async waitFor(pattern: RegExp): Promise<RegExpExecArray> {
      for (let i = 0; i < 500; i++) {
        for (const line of lines) {
          const found = pattern.exec(line)
          if (found) return found
        }
        await Bun.sleep(10)
      }
      throw new Error(`nothing matched ${pattern}:\n${lines.join('\n')}`)
    },
  }
}

/** The machines of the person who accepts them. */
export async function machines(h: TestWica) {
  const read = await h.store.machines('ada')
  if (!read.ok) throw new Error('Wica did not list its machines')
  return read.value
}

/** What an agent of that person gets when it uses `tool` on their machine: a text, or the failure. */
export async function asked(h: TestWica, tool: string, input: Record<string, unknown>) {
  const result = await h.access.calls.call({
    owner: 'ada',
    machine: 'laptop',
    tool,
    input,
    mode: { kind: 'awaited' },
    conversationId: 'c1',
    askedBy: [],
  })
  if (!result.ok) return result.failure._tag
  const { content, _meta } = result.value as { content: { text?: string }[]; _meta?: object }
  return (
    (_meta as Record<string, unknown> | undefined)?.['wica/failure'] ??
    content.map((it) => it.text ?? '').join('')
  )
}

export async function eventually<T>(read: () => Promise<T>): Promise<NonNullable<T>> {
  for (let i = 0; i < 500; i++) {
    const value = await read()
    if (value) return value
    await Bun.sleep(20)
  }
  throw new Error('it never happened')
}
