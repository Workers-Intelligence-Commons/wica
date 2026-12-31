// Wica as Cloudflare composes it: a front on Wica's database forwards the agent endpoints to
// each person's agents, here on a second SQLite database in place of their Durable Object.

import type { ScriptMode } from '@workers-intelligence-commons/harness'
import { reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { holding } from './holds.ts'
import type { AuthMode } from '../../src/auth/routes.ts'
import { cloudflareFront, personAgents } from '../../src/platform/cloudflare.ts'
import { createInstanceSettings } from '../../src/platform/settings.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import type { SqliteDatabase } from '../../src/storage.ts'
import { environmentMasterKey } from '../../src/platform/secrets.ts'
import { scriptsHere } from '../scripts/engine.ts'
import { databases } from '../storage.ts'
import { memoryFiles } from './memory-files.ts'

const MASTER_KEY = environmentMasterKey({
  current: btoa(String.fromCharCode(...new Uint8Array(32).fill(9))),
})

export const ALONE = { kind: 'single-person', launchToken: 'launch', name: 'Ada' } as const
type Script = Parameters<typeof scriptedModel>[0]

/** The settings of the instance as the Worker reads them. */
export const settingsOn = (db: SqliteDatabase) =>
  createInstanceSettings({ store: sqlitePorts(db).settings, now: () => new Date() })

const noneFails = () => undefined

/** `mode` is how people come in, one person alone when absent; `before` writes what it starts with. */
export async function cloudflareLikeWica(
  mode: AuthMode = ALONE,
  /** What the model of this Wica replies; `null` when it has none. */
  script: Script | null = () => reply('Noted.'),
  before?: (db: SqliteDatabase) => Promise<void>,
  /** Runs the scripts agents call their tools from; each tool is called alone when absent. */
  turnScripts?: ScriptMode,
) {
  const closing: (() => Promise<void>)[] = []
  // The people's objects and the Worker share the bucket.
  const store = memoryFiles()
  const wicaDb = await databases.sqlite()
  closing.push(wicaDb.close)
  await before?.(wicaDb.db)
  const pending: Promise<unknown>[] = []
  let ahead = 0
  const alarms: (Date | null)[] = []
  /** The last alarm each object set. */
  const lastAlarm = new Map<string, Date | null>()
  const forwarded: string[] = []
  /** How one request between two objects fails: `lost` on its way, or `unanswered` once it was done. */
  let failing: (path: string) => 'lost' | 'unanswered' | undefined = noneFails
  const between = async (otherId: string, request: Request) => {
    const how = failing(new URL(request.url).pathname)
    if (how === 'lost') throw new Error('the object did not answer')
    const answer = await (await objectOf(otherId)).fetch(request)
    if (how === 'unanswered') throw new Error('the object stopped before it answered')
    return answer
  }
  const objects = new Map<string, ReturnType<typeof personAgents>>()
  const kept = new Map<string, Awaited<ReturnType<typeof databases.sqlite>>>()
  // Each person's and each guest's agents live in their own database, as in their own object.
  const objectOf = async (personId: string) => {
    const found = objects.get(personId)
    if (found) return found
    const objectDb = kept.get(personId) ?? (await databases.sqlite())
    if (!kept.has(personId)) closing.push(objectDb.close)
    kept.set(personId, objectDb)
    const made = personAgents({
      wicaDb: wicaDb.db,
      agentsDb: objectDb.db,
      files: store,
      personId,
      auth: mode,
      ...(script === null
        ? {}
        : { model: { id: 'scripted', port: holding(scriptedModel(script)) } }),
      now: () => new Date(Date.now() + ahead),
      scripts: scriptsHere(),
      ...(turnScripts ? { turnScripts } : {}),
      masterKey: MASTER_KEY,
      background: (work) => void pending.push(work),
      setAlarm: async (at) => {
        alarms.push(at)
        lastAlarm.set(personId, at)
        // One whose moment came rings by itself, after what set it.
        if (at !== null && at.getTime() <= Date.now() + ahead)
          pending.push(Promise.resolve().then(async () => (await objectOf(personId)).alarm()))
      },
      forward: between,
    })
    objects.set(personId, made)
    return made
  }
  const front = cloudflareFront({
    db: wicaDb.db,
    auth: { mode },
    settings: settingsOn(wicaDb.db),
    now: () => new Date(),
    forward: async (personId, request) => {
      forwarded.push(personId)
      return (await objectOf(personId)).fetch(request)
    },
  })
  const launched = await front.request('/auth/launch?token=launch')
  const cookie = launched.headers.getSetCookie()[0]?.split(';')[0] ?? ''
  return {
    front,
    db: wicaDb.db,
    store,
    /** Moves the clock of the people's objects. */
    later: (ms: number) => void (ahead += ms),
    /** Has the requests between two objects fail as `how` says, from now on. */
    failing: (how: typeof failing) => void (failing = how),
    /** Stops every object: the next request starts it again over what it kept. */
    restart: () => objects.clear(),
    /** Rings the alarm of someone's object. */
    alarm: async (personId: string) => (await objectOf(personId)).alarm(),
    cookie,
    forwarded,
    alarms,
    lastAlarm,
    forward: async (personId: string, request: Request) =>
      (await objectOf(personId)).fetch(request),
    async settle() {
      // What ends may have started more.
      for (let done = 0; done < pending.length;) {
        const known = pending.length
        await Promise.all(pending)
        done = known
      }
    },
    async close() {
      for (const close of closing.splice(0)) await close()
    },
  }
}
