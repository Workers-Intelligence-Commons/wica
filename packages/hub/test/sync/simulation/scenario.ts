import {
  conversationStream,
  type Follower,
  followStream,
  indexStream,
  type Json,
  memoryReplicaStore,
  type ReplicaStore,
  type StreamEvent,
} from '@workers-intelligence-commons/wica-hub-client'
import { fail, ok } from '../../../src/result.ts'
import { sqliteSyncLog } from '../../../src/sync/adapters/sqlite/log.ts'
import type { ChangeInput, StreamRights, Wake, WakeEvent } from '../../../src/sync/port.ts'
import { createSyncServer, type SyncServer } from '../../../src/sync/server.ts'
import { type SyncWriter, syncWriter } from '../../../src/sync/writer.ts'
import { FaultyDatabase } from './database.ts'
import { Connection, type CutMode, type LinkProfile } from './network.ts'
import { Machine, World } from './world.ts'

const second = 1000
const minute = 60 * second
const day = 24 * 60 * minute

/** How long the faults last, and how long the healed world has to converge before the judge. */
const activeMs = 20 * minute
const settleMs = 6 * minute
/**
 * How long after losing a right a person may still receive the stream: a hub sees the loss at the
 * next rights wake, or, when that wake is lost, at a ping 30 s after its last check, and a client
 * that stopped pinging is dropped after 60 s.
 */
const revocationGraceMs = 2 * minute

type Process = {
  readonly id: string
  readonly machine: Machine
  alive: boolean
  readonly listeners: Map<string, Set<(event: WakeEvent) => void>>
  readonly server: SyncServer
  readonly writer: SyncWriter
}

type Device = {
  readonly id: string
  readonly person: string
  readonly machine: Machine
  readonly store: ReplicaStore
}

type Followed = { readonly follower: Follower; last: number | null }

type Tab = {
  readonly id: string
  readonly device: Device
  readonly followed: Map<string, Followed>
  open: boolean
}

type Link = { readonly connection: Connection; readonly device: Device; readonly process: Process }

export type ScenarioResult = {
  /** What happened, in order: two runs of one seed give the same trace. */
  readonly trace: readonly string[]
  /** Every broken rule, empty when the scenario passed. */
  readonly failures: readonly string[]
}

const right = (person: string, stream: string) => `${person} ${stream}`

const stable = (entries: Iterable<readonly [string, Json]>) =>
  JSON.stringify([...entries].toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

/**
 * Runs one scenario of the sync, drawn from `seed`: hub processes, clients and one database over a
 * faulty network, then a healed world. Each client must end with the hub's state.
 */
export async function runScenario(seed: number): Promise<ScenarioResult> {
  const world = new World(seed)
  const { rng } = world
  const failures: string[] = []
  let faultsOn = true
  const faults = () => faultsOn

  const profile: LinkProfile = {
    latencyMs: rng.pick([5, 60, 300, 1500]),
    jitterMs: rng.pick([0, 50, 800]),
    bytesPerMs: rng.pick([2, 20, 1000]),
    loss: rng.pick([0, 0.01, 0.05]),
    duplicate: rng.pick([0, 0.01, 0.05]),
    reorder: rng.pick([0, 0.02, 0.1]),
  }
  world.log(`profile ${JSON.stringify(profile)}`)

  const database = new FaultyDatabase(world)
  const log = sqliteSyncLog(database.db)
  const judge = sqliteSyncLog(database.reader)

  // People, their streams and who may read what.
  const people = ['ana', 'bo', 'chen'].slice(0, rng.int(1, 3))
  const conversations = ['c1', 'c2', 'c3', 'c4'].map(conversationStream)
  const streams = [...people.map(indexStream), ...conversations]
  const rights = new Set<string>()
  for (const [i, person] of people.entries()) {
    rights.add(right(person, indexStream(person)))
    for (const [j, conversation] of conversations.entries())
      if (j % people.length === i || rng.chance(0.3)) rights.add(right(person, conversation))
  }
  const mayRead = (person: string, stream: string) => rights.has(right(person, stream))
  const revokedAt = new Map<string, number>()
  const mayStillRead = (person: string, stream: string) =>
    mayRead(person, stream) ||
    world.now - (revokedAt.get(right(person, stream)) ?? Number.NEGATIVE_INFINITY) <=
      revocationGraceMs
  const rightsPort: StreamRights = {
    async canRead(viewer, stream) {
      if (faults() && rng.chance(0.02))
        return fail({ _tag: 'RightsUnavailable', cause: new Error('rights unavailable') })
      return ok(mayRead(viewer, stream))
    },
  }

  // What the log holds at each position, as the writers learnt it when their append succeeded.
  const truth = new Map<string, Map<number, ChangeInput>>()

  // Hub processes, which share the database and wake each other through a lossy bus.
  const processes: Process[] = []
  const links: Link[] = []

  function startProcess(slot: number) {
    const machine = new Machine(world)
    const listeners = new Map<string, Set<(event: WakeEvent) => void>>()
    const id = `hub${slot}@${world.now}`
    const wake: Wake = {
      async notify(stream, event) {
        if (!process.alive) return fail({ _tag: 'WakeUnavailable', cause: new Error('dead') })
        for (const other of processes) {
          if (!other.alive) continue
          if (other !== process && faults() && rng.chance(0.02)) continue
          world.after(other === process ? 0 : rng.int(1, 100), () => {
            if (!other.alive) return
            for (const listener of Array.from(other.listeners.get(stream) ?? [])) listener(event)
          })
        }
        return ok(undefined)
      },
      listen(stream, listener) {
        const set = listeners.get(stream) ?? new Set()
        listeners.set(stream, set)
        const own = (event: WakeEvent) => listener(event)
        set.add(own)
        return () => void set.delete(own)
      },
    }
    const process: Process = {
      id,
      machine,
      alive: true,
      listeners,
      server: createSyncServer({ log, wake, rights: rightsPort, timers: machine.timers() }),
      writer: syncWriter(log, wake),
    }
    processes[slot] = process
    world.log(`start ${id}`)
  }

  function kill(process: Process) {
    if (!process.alive) return
    process.alive = false
    process.machine.dead = true
    world.log(`kill ${process.id}`)
    for (const link of links) if (link.process === process) link.connection.hubDied(rng.chance(0.5))
    const slot = processes.indexOf(process)
    world.after(rng.int(1 * second, 1 * minute), () => {
      if (processes[slot] === process) startProcess(slot)
    })
  }

  const processCount = rng.int(1, 3)
  for (let slot = 0; slot < processCount; slot++) startProcess(slot)
  const aliveProcess = () => {
    const alive = processes.filter((p) => p.alive)
    return alive.length === 0 ? null : rng.pick(alive)
  }

  // Devices and their tabs, each tab following a few streams.
  const devices: Device[] = []
  const tabs: Tab[] = []

  function newDevice(person: string): Device {
    const device = {
      id: `device${devices.length}`,
      person,
      machine: new Machine(world),
      store: memoryReplicaStore(),
    }
    devices.push(device)
    return device
  }

  function openTab(device: Device, wanted: readonly string[]) {
    const tab: Tab = { id: `tab${tabs.length}`, device, followed: new Map(), open: true }
    tabs.push(tab)
    world.log(`open ${tab.id} on ${device.id} of ${device.person}: ${wanted.join(' ')}`)
    for (const stream of wanted) {
      const followed: Followed = { follower: undefined as unknown as Follower, last: null }
      const follower = followStream({
        stream,
        timers: device.machine.timers(),
        random: rng.next,
        store: device.store,
        connect(target, handlers) {
          const process = rng.pick(processes)
          const connection = new Connection(world, profile, faults, handlers, {
            alive: () => process.alive,
            accept: (socket) =>
              process.server.accept(device.person, target, {
                send(text) {
                  checkSent(device.person, target, text)
                  socket.send(text)
                },
                bufferedAmount: () => socket.bufferedAmount(),
                close: () => socket.close(),
              }),
          })
          links.push({ connection, device, process })
          return connection.clientSocket()
        },
        onEvent: (event) => observe(tab, stream, followed, event),
      })
      ;(followed as { follower: Follower }).follower = follower
      tab.followed.set(stream, followed)
    }
  }

  /** Checks that the hub sends a stream's content only to a person who may read it. */
  function checkSent(person: string, stream: string, text: string) {
    const { t } = JSON.parse(text) as { t: string }
    if ((t === 'reload' || t === 'changes') && !mayStillRead(person, stream))
      failures.push(`hub sent ${t} of ${stream} to ${person}, who may not read it`)
  }

  /** Checks, as each event arrives, that the client applies each change once, in order, as written. */
  function observe(tab: Tab, stream: string, followed: Followed, event: StreamEvent) {
    if (event.type === 'reset') {
      const position = followed.follower.replica.position
      if (position !== null && followed.last !== null && position < followed.last)
        failures.push(
          `${tab.id} ${stream}: went back from position ${followed.last} to ${position}`,
        )
      followed.last = position
      return
    }
    if (event.type !== 'changes') return
    for (const change of event.changes) {
      const expected = (followed.last ?? Number.NaN) + 1
      if (change.position !== expected)
        failures.push(
          `${tab.id} ${stream}: applied position ${change.position} where ${expected} was due`,
        )
      const written = truth.get(stream)?.get(change.position)
      const value = change.op === 'put' ? change.value : null
      if (
        written === undefined ||
        written.key !== change.key ||
        JSON.stringify(written.value) !== JSON.stringify(value)
      )
        failures.push(
          `${tab.id} ${stream}: position ${change.position} differs from what was written`,
        )
      followed.last = change.position
    }
  }

  function wantedStreams(person: string) {
    const extra = conversations.filter(() => rng.chance(0.4))
    return [indexStream(person), ...(extra.length > 0 ? extra : [rng.pick(conversations)])]
  }

  for (const person of people) openTab(newDevice(person), wantedStreams(person))
  for (let i = rng.int(0, 2); i > 0; i--) {
    const device = rng.pick(devices)
    openTab(device, wantedStreams(device.person))
  }

  // The actions of the scenario.
  let counter = 0
  let channels = 0

  async function write() {
    const process = aliveProcess()
    if (process === null) return
    const stream = rng.pick(streams)
    const changes: ChangeInput[] = Array.from({ length: rng.int(1, 5) }, () => ({
      key: `k${rng.int(0, 9)}`,
      value: rng.chance(0.2) ? null : { v: ++counter, by: process.id },
    }))
    if (faults() && rng.chance(0.05)) database.failIn = rng.int(0, 4)
    const killBetween = faults() && rng.chance(0.03)
    const result = killBetween
      ? await log.append(stream, changes)
      : await process.writer.append(stream, changes)
    database.failIn = null
    if (result.ok) record(stream, result.value.head, changes)
    world.log(
      `write ${stream} ${changes.length} → ${result.ok ? result.value.head : result.failure._tag}`,
    )
    if (killBetween) kill(process)
  }

  function record(stream: string, head: number, changes: readonly ChangeInput[]) {
    const positions = truth.get(stream) ?? new Map<number, ChangeInput>()
    truth.set(stream, positions)
    changes.forEach((change, i) => positions.set(head - changes.length + 1 + i, change))
  }

  function live() {
    const process = aliveProcess()
    if (process === null) return
    const stream = rng.pick(conversations)
    const channel = `ch${++channels}`
    const pieces = rng.int(1, 30)
    let text = ''
    world.log(`live ${stream} ${channel} ${pieces} pieces`)
    let at = 0
    for (let i = 0; i < pieces; i++) {
      at += rng.int(20, 500)
      world.after(at, () => {
        if (!process.alive) return
        const piece = `word${i} `.repeat(rng.int(1, 20))
        void process.writer.live(stream, channel, text.length, piece)
        text += piece
      })
    }
    world.after(at + 50, () => {
      if (!process.alive) return
      void process.writer.liveEnd(stream, channel)
      void process.writer.append(stream, [{ key: channel, value: { text } }]).then((result) => {
        if (result.ok) record(stream, result.value.head, [{ key: channel, value: { text } }])
      })
    })
  }

  function changeRights() {
    const person = rng.pick(people)
    const stream = rng.pick(conversations)
    const key = right(person, stream)
    if (rights.has(key)) {
      rights.delete(key)
      revokedAt.set(key, world.now)
    } else rights.add(key)
    world.log(`rights ${key} → ${rights.has(key)}`)
    const process = aliveProcess()
    if (process !== null && !(faults() && rng.chance(0.1)))
      void process.writer.rightsChanged(stream)
  }

  function cut() {
    const open = links.filter((l) => l.connection.open)
    if (open.length === 0) return
    const mode = rng.pick<CutMode>(['both', 'client', 'hub', 'none'])
    world.log(`cut ${mode}`)
    rng.pick(open).connection.cut(mode)
  }

  function sleep() {
    const device = rng.pick(devices)
    if (!device.machine.awake) return
    const duration = rng.chance(0.15)
      ? rng.int(1 * day, 3 * day)
      : rng.int(10 * second, 30 * minute)
    device.machine.asleepUntil = world.now + duration
    world.log(`sleep ${device.id} for ${duration}`)
    for (const link of links) if (link.device === device) link.connection.cut('none')
  }

  function closeTab(tab: Tab) {
    tab.open = false
    for (const { follower } of tab.followed.values()) follower.close()
  }

  function reloadTab() {
    const candidates = tabs.filter((t) => t.open && t.device.machine.awake)
    if (candidates.length === 0) return
    const tab = rng.pick(candidates)
    world.log(`reload ${tab.id}`)
    closeTab(tab)
    openTab(tab.device, [...tab.followed.keys()])
  }

  function changeDevice() {
    const candidates = tabs.filter((t) => t.open)
    if (candidates.length === 0) return
    const tab = rng.pick(candidates)
    world.log(`change device from ${tab.id}`)
    closeTab(tab)
    openTab(newDevice(tab.device.person), [...tab.followed.keys()])
  }

  function retryForbidden() {
    for (const tab of tabs)
      if (tab.open) for (const { follower } of tab.followed.values()) follower.retry()
  }

  const actions: [weight: number, run: () => unknown][] = [
    [30, write],
    [6, live],
    [5, changeRights],
    [3, () => kill(rng.pick(processes))],
    [2, () => (database.downUntil = world.now + rng.int(1 * second, 2 * minute))],
    [3, () => void log.trim(rng.pick(streams), rng.int(0, 20))],
    [6, cut],
    [2, sleep],
    [2, reloadTab],
    [1, changeDevice],
    [1, () => openTab(rng.pick(devices), wantedStreams(rng.pick(devices).person))],
    [3, retryForbidden],
  ]
  const totalWeight = actions.reduce((sum, [weight]) => sum + weight, 0)
  const count = rng.int(40, 160)
  for (let i = 0; i < count; i++) {
    world.at(rng.int(0, activeMs - minute), () => {
      let draw = rng.next() * totalWeight
      for (const [weight, run] of actions) {
        draw -= weight
        if (draw < 0) {
          void run()
          return
        }
      }
    })
  }

  await world.runUntil(activeMs)
  const awake = Math.max(world.now, ...devices.map((d) => d.machine.asleepUntil))
  await world.runUntil(awake)

  // Heal the world: the network stops failing, every hub process runs, the database answers.
  faultsOn = false
  database.downUntil = 0
  database.failIn = null
  for (const [slot, process] of processes.entries()) if (!process.alive) startProcess(slot)
  world.log('heal')
  retryForbidden()
  await world.runUntil(world.now + settleMs)

  // Judge: every open tab holds what the hub holds for each stream it may read, and nothing else.
  for (const tab of tabs.filter((t) => t.open)) {
    for (const [stream, { follower }] of tab.followed) {
      const where = `${tab.id} of ${tab.device.person} on ${stream}`
      const { replica } = follower
      if (!mayRead(tab.device.person, stream)) {
        if (follower.status() !== 'forbidden' || replica.entries.size > 0)
          failures.push(`${where}: still holds a stream it may not read (${follower.status()})`)
        continue
      }
      const snapshot = await judge.snapshot(stream)
      if (!snapshot.ok) throw new Error('the judge could not read the database')
      const expected = stable(snapshot.value.entries.map((e) => [e.key, e.value] as const))
      if (follower.status() !== 'live') failures.push(`${where}: ends ${follower.status()}`)
      if (replica.position !== snapshot.value.head)
        failures.push(
          `${where}: at position ${replica.position}, the hub at ${snapshot.value.head}`,
        )
      if (stable(replica.entries) !== expected)
        failures.push(`${where}: entries differ from the hub's`)
      if (replica.live.size > 0)
        failures.push(`${where}: live text left in ${[...replica.live.keys()].join(' ')}`)
      world.log(`judge ${where}: ${follower.status()} at ${replica.position}`)
    }
  }
  const stale = links.filter((l) => l.connection.openOnHubOnly).length
  if (stale > 0) failures.push(`the hub still serves ${stale} connections their clients left`)
  return { trace: world.trace, failures }
}
