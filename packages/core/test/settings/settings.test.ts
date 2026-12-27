// The live settings of the instance (ADR 0080): a change applies at once where it is made and a few
// seconds later everywhere else, its secrets are encrypted, and what stops half-way changes nothing.

import { afterEach, expect, test } from 'bun:test'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import type { SettingStore } from '../../src/settings/port.ts'
import {
  createInstanceSettings,
  DEFAULT_SETTINGS,
  SETTINGS_KEPT_MS,
} from '../../src/settings/settings.ts'
import { fail } from '../../src/result.ts'
import { databases } from '../storage.ts'

const closing: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of closing.splice(0)) await close()
})

/** Servers of one Wica over one database, whose clock a test moves. */
async function servers(wrap: (store: SettingStore) => SettingStore = (store) => store) {
  const { db, close } = await databases.sqlite()
  closing.push(close)
  const ports = sqlitePorts(db)
  let at = new Date('2026-12-20T10:00:00Z')
  const now = () => at
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now,
  })
  return {
    store: ports.settings,
    server: () => createInstanceSettings({ store: wrap(ports.settings), secrets, now }),
    later: (ms: number) => void (at = new Date(at.getTime() + ms)),
    /** The names of the secrets the instance keeps. */
    kept: async () => {
      const listed = await secrets.list({ kind: 'instance' })
      return listed.ok ? listed.value.map(({ name }) => name) : []
    },
    raw: async () => JSON.stringify(await ports.settings.all()),
  }
}

const mail = {
  from: 'wica@example.org',
  smtp: {
    host: 'mail.example.org',
    port: 587,
    security: 'starttls',
    user: 'w',
    password: 'hunter2',
  },
} as const

test('nothing set gives the defaults, and a change applies at once here and soon elsewhere', async () => {
  const t = await servers()
  const [here, there] = [t.server(), t.server()]
  await there.refresh()
  expect(there.current()).toEqual(DEFAULT_SETTINGS)
  const saved = await here.change('limits', (limits) => ({ ...limits, dailyWakes: 7 }))
  expect(saved.ok).toBe(true)
  expect(here.current().limits.dailyWakes).toBe(7)
  await there.refresh()
  expect(there.current().limits.dailyWakes).toBe(100)
  t.later(SETTINGS_KEPT_MS)
  await there.refresh()
  expect(there.current().limits.dailyWakes).toBe(7)
})

test('a secret is encrypted apart from the setting, read back, and gone once replaced or removed', async () => {
  const t = await servers()
  const here = t.server()
  expect((await here.change('email', () => mail)).ok).toBe(true)
  expect(await t.raw()).not.toContain('hunter2')
  expect(await t.kept()).toHaveLength(1)
  const there = t.server()
  await there.refresh()
  expect(there.current().email).toEqual(mail)
  const other = { ...mail, smtp: { ...mail.smtp, password: 'other' } }
  expect((await here.change('email', () => other)).ok).toBe(true)
  expect(await t.kept()).toHaveLength(1)
  t.later(SETTINGS_KEPT_MS)
  await there.refresh()
  expect(there.current().email).toEqual(other)
  expect((await here.change('email', () => null)).ok).toBe(true)
  expect(here.current().email).toBeNull()
  expect(await t.kept()).toHaveLength(0)
  t.later(SETTINGS_KEPT_MS)
  await there.refresh()
  expect(there.current().email).toBeNull()
})

test('two changes at once from two servers never lose one in silence', async () => {
  const t = await servers()
  const done = await Promise.all([
    t.server().change('limits', (limits) => ({ ...limits, dailyWakes: 1 })),
    t.server().change('limits', (limits) => ({ ...limits, fileMaxMb: 2 })),
  ])
  const told = done.filter((it) => !it.ok).map((it) => (it.ok ? '' : it.failure._tag))
  const reader = t.server()
  await reader.refresh()
  const { dailyWakes, fileMaxMb } = reader.current().limits
  const kept = [dailyWakes === 1, fileMaxMb === 2].filter(Boolean).length
  expect(kept + told.length).toBe(2)
  for (const tag of told) expect(tag).toBe('SettingChanged')
})

test('a change the database refuses leaves the setting and no secret behind', async () => {
  let broken = false
  const t = await servers((store) => ({
    all: () => store.all(),
    put: async (...asked) =>
      broken ? fail({ _tag: 'StorageUnavailable', cause: 'down' }) : store.put(...asked),
  }))
  const here = t.server()
  await here.change('email', () => mail)
  const before = await t.kept()
  broken = true
  const refused = await here.change('email', () => ({ from: 'b@example.org', smtp: mail.smtp }))
  expect(refused.ok).toBe(false)
  expect(here.current().email).toEqual(mail)
  expect(await t.kept()).toEqual(before)
})

test('a database that stops answering leaves the settings as they were last read', async () => {
  let broken = false
  const t = await servers((store) => ({
    put: (...asked) => store.put(...asked),
    all: async () => (broken ? fail({ _tag: 'StorageUnavailable', cause: 'down' }) : store.all()),
  }))
  const here = t.server()
  await here.change('limits', (limits) => ({ ...limits, dailyWakes: 7 }))
  broken = true
  t.later(SETTINGS_KEPT_MS)
  await here.refresh()
  expect(here.current().limits.dailyWakes).toBe(7)
})
