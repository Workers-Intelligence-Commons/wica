// What an agent left running on a machine ends with the right to have it there (ADR 0082): the
// commands and the programs someone asked for, when they may no longer talk to the agent, and every
// program of an agent that may no longer use the machine.

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { asPerson } from '../src/authz/port.ts'
import { Refusal } from '../src/services/port.ts'
import { obedient } from './fixtures/two-people.ts'
import { type Whole, whole } from './fixtures/whole-wica.ts'
import { share } from './share.ts'
import { yolo } from './yolo.ts'

setDefaultTimeout(30_000)

let t: Whole
afterEach(async () => {
  await t.settle()
  await t.close()
})

const description = { os: 'linux', arch: 'x64', release: '1', hostname: 'laptop', programs: [] }

const withBob = () => ({
  thing: { kind: 'agent', id: t.agent },
  with: { kind: 'person', id: 'bob' },
})

const said = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
})

/** A computer that keeps what it is asked to run until it is told to stop it. */
function computer() {
  let n = 0
  const programs = new Map<string, string>()
  const commands = new Set<string>()
  return {
    programs,
    commands,
    running: () => [...programs.values(), ...commands].toSorted(),
    leaves: () => t.links.detach(t.links.connection('m1')!),
    attach: (owner: string) =>
      t.links.attach({
        machineId: 'm1',
        owner,
        async call(tool, input, signal) {
          const command = String(input['command'])
          if (tool === 'start_process') {
            const id = `task-${++n}`
            programs.set(id, command)
            return said({ taskId: id, command, status: 'working' })
          }
          if (tool === 'stop_process') {
            programs.delete(String(input['task_id']))
            return said({})
          }
          commands.add(command)
          return new Promise((_, reject) =>
            signal?.addEventListener('abort', () => {
              commands.delete(command)
              reject(new Error('stopped'))
            }),
          )
        },
        forward: async () => ({ ok: false, failure: { _tag: 'Failed', message: 'none' } }) as const,
        pushLocalServers: () => undefined,
        close: () => undefined,
      }),
  }
}

const calls = async (person: string, tool: string, command: string, more: object = {}) => {
  const text = `CALL ${tool} ${JSON.stringify({ machine: 'laptop', command, ...more })}`
  const from = person === 'ada' ? {} : { from: { kind: 'someone', personId: person, name: person } }
  await t.wica.agents.send('ada', t.agent, [{ type: 'text', text }], from as never)
}
const until = async (running: readonly string[], it: ReturnType<typeof computer>) => {
  for (let tries = 0; tries < 200; tries++) {
    if (it.running().join() === running.join()) break
    await Bun.sleep(10)
  }
  expect(it.running()).toEqual([...running])
}

const does = async (name: string, input: Record<string, unknown>) => {
  const answer = await t.wica.services.byPerson(asPerson('ada'), name, input)
  expect(answer instanceof Refusal ? `${name}: ${answer.error} ${answer.reason}` : null).toBe(null)
}

/** Ada's Wicamarade, shared with Bob, uses a computer of `owner`. */
async function scene(on: 'sqlite' | 'postgres', owner = 'ada') {
  t = await whole({ script: obedient, on })
  const { machines, auth } = t.ports
  await auth.people.create({ id: 'dora', name: 'dora', at: t.now() })
  const at = t.now()
  const code = 'CODE'
  await machines.createPairing({
    id: 'p',
    code,
    secretHash: 'h',
    name: 'laptop',
    suite: 's',
    publicKey: 'k',
    description: null,
    callback: null,
    machineId: null,
    createdAt: at,
    expiresAt: new Date(at.getTime() + 60_000),
  })
  await machines.approvePairing({ code, owner, machineId: 'm1', now: at })
  await machines.recordConnection({ id: 'm1', bootId: 'b1', description, now: at })
  if (owner !== 'ada') await share(t.ports, owner, 'machine', 'm1', 'acme')
  await yolo(t.ports, 'ada')
  await does('set_agent_grants', { agent: t.agent, machines: ['m1'] })
  await does('give_access', { ...withBob(), level: 'use' })
  const it = computer()
  it.attach(owner)
  return it
}
const taken = () => does('take_access', withBob())

const trashed = () => does('trash_conversation', { conversation: t.agent })
const erased = async () =>
  expect(await t.wica.agents.erase('ada', t.agent)).toMatchObject({ ok: true })
const kept = async () => {
  const tasks = await t.ports.machines.startedTasks()
  return tasks.ok ? tasks.value.length : null
}

for (const on of ['sqlite', 'postgres'] as const)
  describe(`on ${on}`, () => {
    test('what someone had it run ends when they may no longer talk to it, and nothing else', async () => {
      const it = await scene(on)
      await calls('ada', 'machines__start_process', 'hers')
      await until(['hers'], it)
      await calls('bob', 'machines__start_process', 'his')
      await until(['hers', 'his'], it)
      await calls('bob', 'machines__run_command', 'his command', { background: true })
      await until(['hers', 'his', 'his command'], it)
      await taken()
      await until(['hers'], it)
      const left = await t.ports.machines.startedTasks()
      expect(left.ok && left.value.map(({ askedBy }) => askedBy)).toEqual([[]])
    })

    test('a program ends when its agent may no longer use the machine', async () => {
      const it = await scene(on)
      await calls('ada', 'machines__start_process', 'hers')
      await until(['hers'], it)
      await does('set_agent_grants', { agent: t.agent, machines: [] })
      await until([], it)
    })

    test("a program ends when its agent's person may no longer use the machine", async () => {
      const it = await scene(on, 'dora')
      await calls('ada', 'machines__start_process', 'hers')
      await until(['hers'], it)
      // The storage changes under Wica here, as when a role ends at its date.
      expect(
        await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'owner' }),
      ).toMatchObject({
        ok: true,
      })
      expect(await t.ports.orgs.removeMember('acme', 'ada')).toMatchObject({ ok: true })
      t.later(6)
      await t.wica.agents.tick()
      await until([], it)
    })

    test('a program ends once its machine is back, and when an access ends at its date', async () => {
      const it = await scene(on)
      // Bob now talks to it as a member of Acme, for ten minutes.
      await taken()
      await share(t.ports, 'ada', 'agent', t.agent, 'acme')
      await t.ports.orgs.removeMember('acme', 'bob')
      await t.ports.orgs.setTemporaryRole({
        personId: 'bob',
        organizationId: 'acme',
        role: 'member',
        until: new Date(Date.now() + 10 * 60_000),
      } as never)
      await calls('bob', 'machines__start_process', 'his')
      await until(['his'], it)
      const ticked = async (minutes: number) => {
        t.later(minutes)
        const next = await t.wica.agents.tick()
        expect(next).toMatchObject({ ok: true })
        return next.ok ? next.value : null
      }
      // Wica looks again by itself, since a date tells nobody.
      expect(await ticked(6)).not.toBeNull()
      await until(['his'], it)
      it.leaves()
      expect(await ticked(6)).not.toBeNull()
      await until(['his'], it)
      it.attach('ada')
      expect(await ticked(6)).toBeNull()
      await until([], it)
    })

    describe('a Wicamarade put away', () => {
      test('in the trash has its programs stopped, which restoring it does not start again', async () => {
        const it = await scene(on)
        await calls('ada', 'machines__start_process', 'hers')
        await until(['hers'], it)
        await calls('ada', 'machines__run_command', 'her command', { background: true })
        await until(['her command', 'hers'], it)
        await trashed()
        await until([], it)
        await t.settle()
        expect(await t.wica.agents.restore('ada', t.agent)).toMatchObject({ ok: true })
        await t.settle()
        expect(it.running()).toEqual([])
      })

      test('while its machine is away has them stopped once the machine is back, even restored', async () => {
        const it = await scene(on)
        await calls('ada', 'machines__start_process', 'hers')
        await until(['hers'], it)
        it.leaves()
        await trashed()
        await t.settle()
        await t.wica.agents.restore('ada', t.agent)
        await t.settle()
        it.attach('ada')
        t.later(6)
        await t.wica.agents.tick()
        await until([], it)
      })

      test('for good loses no program that is not stopped yet, whoever is erased with it', async () => {
        for (const all of [false, true]) {
          const it = await scene(on, 'dora')
          await calls('ada', 'machines__start_process', 'hers')
          await until(['hers'], it)
          it.leaves()
          if (all) {
            expect(await t.wica.agents.eraseOwner('ada')).toMatchObject({ ok: true })
            await t.ports.auth.people.erase('ada')
          } else {
            await trashed()
            await erased()
          }
          await t.settle()
          expect(await kept()).toBe(1)
          t.later(6)
          await t.wica.agents.tick()
          expect(it.running()).toEqual(['hers'])
          it.attach('dora')
          t.later(6)
          await t.wica.agents.tick()
          await until([], it)
          expect(await kept()).toBe(0)
          if (!all) await t.close()
        }
      })
    })
  })
