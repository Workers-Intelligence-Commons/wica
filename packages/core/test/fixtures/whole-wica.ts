// The whole of Wica with every module turned on, where nothing outside answers, for the tests that
// go through every route and every service (ADR 0056): what only a setting turns on is there too.

import type { ConversationEntry } from '@workers-intelligence-commons/wica-client/api'
import { conversationStream } from '@workers-intelligence-commons/wica-client/protocol'
import type { Database } from 'bun:sqlite'
import type { ToolsPort } from '@workers-intelligence-commons/harness'
import { setSystemTime } from 'bun:test'
import { reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { holding } from './holds.ts'
import { defaultSuite, webSuites } from '../../src/protocol/suites/index.ts'
import { upgradeWebSocket } from 'hono/bun'
import type { NotificationChannel, Wake as Queued } from '../../src/agents/port.ts'
import type { Action, Resource } from '../../src/authz/port.ts'
import { createConsents } from '../../src/consent/consents.ts'
import { inProcessLinks } from '../../src/machines/adapters/in-process/links.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { accessEndedOn, inProcessWake } from '../../src/platform/process.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { postgresAgentsStorage, postgresPorts } from '../../src/platform/postgres.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { callerOfAgent } from '../../src/services.ts'
import type { WicaPorts } from '../../src/options.ts'
import type { ScriptMode } from '@workers-intelligence-commons/harness'
import type { Scripts } from '../../src/scripts/port.ts'
import { scriptsHere } from '../scripts/engine.ts'
import type { Wake } from '../../src/sync/port.ts'
import { databases } from '../storage.ts'
import { memoryFiles } from './memory-files.ts'
import type { SignIn } from '../../src/auth/port.ts'
import { closed } from '../auth/fake-sign-in.ts'

const now = () => new Date()
const MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)))
const text = (id: string) => ({ id, version: '1', title: id, body: id })

type GuestLimit = { readonly guestDailyMessages?: () => number }

const storages = {
  sqlite: async (wake: Wake, daily: GuestLimit) => {
    const { db, close } = await databases.sqlite()
    return {
      db,
      close,
      stored: sqlitePorts(db, daily, accessEndedOn(wake)),
      agentsStorage: sqliteAgentsStorage(db),
    }
  },
  postgres: async (wake: Wake, daily: GuestLimit) => {
    const { db, close } = await databases.postgres()
    return {
      db,
      close,
      stored: postgresPorts(db, daily, accessEndedOn(wake)),
      agentsStorage: postgresAgentsStorage(db),
    }
  },
}

/**
 * Ada administers this Wica and owns Acme, where Bob is a member, and has two agents. `later` moves
 * the clock of the whole process, which `close` sets back.
 */
export async function whole(
  options: {
    /** Answers the Connectors, in place of nothing. */
    readonly connectorFetch?: typeof fetch
    /** Answers the providers of models, in place of nothing. */
    readonly modelFetch?: typeof fetch
    /** What the agents' model replies; `Done.` when absent. */
    readonly script?: Parameters<typeof scriptedModel>[0]
    /** The tools every agent has, besides Wica's own. */
    readonly tools?: ToolsPort
    /** Runs the scripts of checks in place of the engine of this process. */
    readonly scripts?: Scripts
    /** Runs the scripts agents call their tools from (ADR 0104); each tool is called alone when absent. */
    readonly turnScripts?: ScriptMode
    /** Where it keeps everything; the tables are then read as text on SQLite alone. */
    readonly on?: 'sqlite' | 'postgres'
    /** How many answers a guest may have a day; the usual number when absent. */
    readonly guestDailyMessages?: number
    /** Where notifications go, at once; nowhere when absent. */
    readonly channels?: readonly NotificationChannel[]
    /** How people come in; a way nobody comes through when absent. */
    readonly signIn?: SignIn
    /** A local Wica, where one person pays for everything. */
    readonly alone?: true
    /** This Wica has no model of its own. */
    readonly noModel?: true
    /** What the storage of the agents fails to do, for as long as it says so. */
    readonly fails?: (what: { readonly appends: string } | { readonly queues: Queued }) => boolean
    /** Writes what the server finds as it first starts. */
    readonly before?: (ports: WicaPorts) => Promise<void>
  } = {},
) {
  const wake = inProcessWake()
  const daily = options.guestDailyMessages
  const { db, close, stored, agentsStorage } = await storages[options.on ?? 'sqlite'](
    wake,
    daily === undefined ? {} : { guestDailyMessages: () => daily },
  )
  let refusing = false
  const asked: string[] = []
  const questions: { action: Action; resource: Resource }[] = []
  const ports = {
    ...stored,
    authorization: {
      ...stored.authorization,
      may: (...question: Parameters<typeof stored.authorization.may>) => {
        asked.push(question[1])
        questions.push({ action: question[1], resource: question[2] })
        return refusing
          ? Promise.resolve({ ok: true, value: false } as const)
          : stored.authorization.may(...question)
      },
    },
  } as typeof stored
  const pending = new Set<Promise<unknown>>()
  const nowhere = (async () => {
    throw new TypeError('fetch failed')
  }) as unknown as typeof fetch
  const links = inProcessLinks()
  const model = scriptedModel(options.script ?? (() => reply('Done.')))
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: MASTER_KEY }),
    now,
    fetch: nowhere,
  })
  const kept = memoryFiles()
  const fails = options.fails ?? (() => false)
  const storage: typeof agentsStorage = (changed) => {
    const all = agentsStorage(changed)
    return {
      ...all,
      journal: {
        ...all.journal,
        append: async (...what) => {
          if (fails({ appends: what[0] })) throw new Error('the database did not answer')
          return all.journal.append(...what)
        },
      },
      store: {
        ...all.store,
        enqueue: async (id, queued, at) =>
          fails({ queues: queued })
            ? { ok: false, failure: { _tag: 'StorageUnavailable', cause: 'no answer' } }
            : all.store.enqueue(id, queued, at),
      },
    }
  }
  /** Wica as one process runs it over the storage: called again, it is Wica after a restart. */
  const started = (scripts: Scripts = options.scripts ?? scriptsHere()) =>
    assembleWica({
      scripts,
      ...(options.turnScripts ? { turnScripts: options.turnScripts } : {}),
      ports,
      ...(options.channels ? { channels: () => options.channels ?? [], notifyAfterMs: 0 } : {}),
      agentsStorage: storage,
      files: kept,
      wake,
      upgradeWebSocket,
      auth: { mode: { kind: 'sign-in', signIn: options.signIn ?? closed } },
      now,
      ...(options.noModel ? {} : { defaultModel: { id: 'scripted', port: holding(model) } }),
      ...(options.alone ? { alone: true } : {}),
      modelFetch: options.modelFetch ?? nowhere,
      secrets,
      ...(options.tools ? { toolSources: () => [options.tools as ToolsPort] } : {}),
      consents: createConsents(ports.consent, {
        kind: 'official',
        texts: [text('terms')],
      }),
      connectors: { fetch: options.connectorFetch ?? nowhere },
      machines: {
        links,
        routes: {
          host: links,
          suites: webSuites,
          suite: defaultSuite,
          endpoints: { allow: () => true },
          // The computer of a local Wica, where every folder opens and nothing is kept.
          computer: {
            machine: () => null,
            view: () => ({ account: 'ada', shell: false, folders: [] }),
            folder: async (path) => ({ ok: true, value: path }),
            openFolder: async () => ({ ok: true, value: undefined }),
            closeFolder: async () => ({ ok: true, value: undefined }),
            setShell: async () => ({ ok: true, value: undefined }),
          },
        },
      },
      background: (work) => {
        const tracked = work.catch(() => undefined).finally(() => pending.delete(tracked))
        pending.add(tracked)
      },
    })
  await options.before?.(ports)
  const wica = started()
  for (const id of ['ada', 'bob']) await ports.auth.people.create({ id, name: id, at: now() })
  await ports.orgs.setInstanceAdmin('ada', true)
  await ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: now() })
  await ports.orgs.setMember('acme', { personId: 'ada', role: 'owner' })
  await ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
  const made = async (name: string) => {
    const created = await wica.agents.create('ada', { name })
    if (!created.ok) throw new Error('no agent')
    return created.value.id
  }
  const [agent, other] = [await made('Vie perso'), await made('Papers')]
  const client = (db as unknown as { $client: Database }).$client
  const tables =
    options.on === 'postgres'
      ? []
      : client
          .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table'")
          .all()
          .map(({ name }) => name)
  return {
    wica,
    started,
    model,
    /** The keys of what a stream says now, such as a person's index. */
    keysOf: async (stream: string) => {
      const read = await agentsStorage(async () => {}).log.snapshot(stream)
      if (!read.ok) throw new Error('no stream')
      return read.value.entries.map((entry) => entry.key)
    },
    /** The items of a conversation, in their order. */
    itemsOf: async (conversation: string) => {
      const read = await agentsStorage(async () => {}).log.snapshot(
        conversationStream(conversation),
      )
      if (!read.ok) throw new Error('no stream')
      return read.value.entries
        .map(({ value }) => value as unknown as ConversationEntry)
        .toSorted((a, b) => a.seq - b.seq)
        .map(({ item }) => item)
    },
    ports,
    /** The store of the files' bytes. */
    store: kept,
    /** The connections of its machines, where a test attaches one. */
    links,
    /** Wica's secrets, under a test master key. */
    secrets,
    /** Its database, which tests of SQLite read themselves. */
    db: db as Awaited<ReturnType<typeof databases.sqlite>>['db'],
    agent,
    other,
    /** What the tables hold now, as text. */
    read: (names: readonly string[] = tables) =>
      Object.fromEntries(
        names.map((name) => [name, JSON.stringify(client.query(`SELECT * FROM "${name}"`).all())]),
      ),
    columns: (table: string, columns: readonly string[]) =>
      JSON.stringify(
        client
          .query(`SELECT ${columns.join(', ')} FROM "${table}" WHERE id IN (?, ?)`)
          .all(agent, other),
      ),
    now,
    later: (minutes: number) => void setSystemTime(new Date(Date.now() + minutes * 60_000)),
    /** A call of the agent `id`, as Wica names it. */
    async caller(id: string, callId: string) {
      const found = await wica.agents.find(id)
      if (!found.ok || found.value === null) throw new Error('no agent')
      return callerOfAgent(found.value, callId, async () => 'owner')
    },
    /** The actions the authorization was asked about, in order. */
    asked,
    /** The same with the resource each was about. */
    questions,
    /** From now on, the authorization refuses everything. */
    refuseAll: () => void (refusing = true),
    settle: async () => {
      while (pending.size > 0) await Promise.all(pending)
    },
    close: async () => {
      setSystemTime()
      await close()
    },
  }
}
export type Whole = Awaited<ReturnType<typeof whole>>
