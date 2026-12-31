import { describe, expect, test } from 'bun:test'
import { healthStoreConformance } from '../src/health/conformance.ts'
import { createWica } from '../src/wica.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
import { databases } from './storage.ts'
import { closed } from './auth/fake-sign-in.ts'

/** The version the repository's package.json sets, which every built Wica reports. */
const { version } = (await Bun.file(new URL('../../../package.json', import.meta.url)).json()) as {
  version: string
}

const auth = { mode: { kind: 'sign-in', signIn: closed } } as const

healthStoreConformance(databases)

describe('GET /health', () => {
  test('answers 200 with the probe and the version of Wica once the storage answered', async () => {
    const { db, close } = await databases.sqlite()
    const now = new Date('2026-12-05T10:00:00Z')
    const wica = createWica({ ports: sqlitePorts(db), auth, now: () => now })
    const response = await wica.request('/health')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      status: 'ok',
      checkedAt: '2026-12-05T10:00:00.000Z',
      count: 1,
      version,
    })
    await close()
  })

  test('answers 503 when the storage does not answer', async () => {
    const { db, close } = await databases.sqlite()
    await close()
    const wica = createWica({ ports: sqlitePorts(db), auth, now: () => new Date() })
    const response = await wica.request('/health')
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ status: 'unavailable', version })
  })
})
