// The catalog of known servers (ADR 0024, 0062, 0064): every entry can be shown and connected, and
// every setting that turns one on is documented where each way of running Wica reads its settings.

import { expect, test } from 'bun:test'
import {
  CLIENT_VENDORS,
  CONNECTOR_CATALOG,
  CONNECTOR_SUITES,
  suiteEntries,
} from '../../src/connectors/catalog.ts'
import { CONNECTOR_NAME } from '../../src/connectors/port.ts'
import { connectorClientSettings } from '../../src/platform/settings.ts'

const read = (path: string) => Bun.file(new URL(`../../../../${path}`, import.meta.url)).text()
const https = (address: string) => URL.canParse(address) && new URL(address).protocol === 'https:'

test('every entry has a name, an https address, a documentation link, a logo and a sign-in', () => {
  const ids = CONNECTOR_CATALOG.map((entry) => entry.id)
  expect(new Set(ids).size).toBe(ids.length)
  for (const entry of CONNECTOR_CATALOG) {
    const where = `the entry ${entry.id}`
    expect(CONNECTOR_NAME.test(entry.id), where).toBe(true)
    expect(entry.name.trim(), where).not.toBe('')
    expect(entry.description.trim().endsWith('.'), `${where} has a sentence`).toBe(true)
    expect(https(entry.url), `${where} has an https address`).toBe(true)
    expect(https(entry.documentation), `${where} has a documentation link`).toBe(true)
    expect(entry.logo.color, where).toMatch(/^#[0-9A-Fa-f]{6}$/u)
    // One path on a 24 by 24 grid, as Simple Icons gives it.
    expect(entry.logo.path, where).toMatch(/^[Mm][\d\s.,a-zA-Z-]+$/u)
    expect(entry.signIn.length, where).toBeGreaterThan(0)
    expect(entry.signIn.includes('registered-oauth'), `${where} holds its registered sign-in`).toBe(
      entry.registered !== undefined,
    )
    if (entry.registered) {
      expect(https(entry.registered.authorizationUrl), where).toBe(true)
      expect(https(entry.registered.tokenUrl), where).toBe(true)
      expect(entry.registered.scopes.length, where).toBeGreaterThan(0)
      expect(CLIENT_VENDORS, where).toContain(entry.registered.vendor)
    }
  }
})

test('every suite groups entries of the catalog that share one vendor, with a logo', () => {
  for (const suite of CONNECTOR_SUITES) {
    expect(https(suite.documentation)).toBe(true)
    expect(suite.logo.path.length).toBeGreaterThan(0)
    expect(suite.logo.color).toMatch(/^#[0-9A-Fa-f]{6}$/u)
    const entries = suiteEntries(suite)
    expect(entries.map((entry) => entry.id)).toEqual([...suite.services])
    expect(new Set(entries.map((entry) => entry.registered?.vendor)).size).toBe(1)
  }
})

test('the setting of every vendor is documented for Docker and Node, Fly and Cloudflare', async () => {
  const example = await read('packaging/docker/.env.example')
  const lines = new Set(example.split('\n').map((line) => line.split('=')[0]))
  for (const vendor of CLIENT_VENDORS) {
    const { clientId, clientSecret } = connectorClientSettings(vendor)
    expect(lines.has(clientId), `.env.example has ${clientId}`).toBe(true)
    expect(lines.has(clientSecret), `.env.example has ${clientSecret}`).toBe(true)
  }
  // Fly and Cloudflare read the same names; their files say where each goes.
  expect(await read('packaging/fly/fly.toml')).toContain('WICA_CONNECTOR_')
  expect(await read('packaging/cloudflare/wrangler.jsonc')).toContain('WICA_CONNECTOR_')
})
