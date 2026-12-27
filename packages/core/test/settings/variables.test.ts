// The variables a Wica starts from (ADR 0080): right ones give what they say, and wrong ones are told
// all at once, each in a sentence that names the variable and says what is accepted.

import { describe, expect, test } from 'bun:test'
import {
  readVariables,
  unknownVariables,
  VARIABLES,
  wrongStart,
} from '../../src/platform/variables.ts'

const key = (letter: string) => btoa(letter.repeat(32))
const RIGHT = {
  WICA_URL: 'https://wica.example.org',
  WICA_DATABASE_URL: 'postgresql://wica:pass@db:5432/wica',
  WICA_MASTER_KEY: key('k'),
}
const SSO = {
  WICA_SIGN_IN: 'sso',
  WICA_SSO_URL: 'https://id.example.org/realms/team',
  WICA_SSO_CLIENT_ID: 'wica',
  WICA_SSO_CLIENT_SECRET: 'hunter3',
}

const read = async (env: Record<string, string>, platform: 'node' | 'cloudflare' = 'node') => {
  const found = await readVariables(env, platform)
  if (!found.ok) throw new Error(wrongStart(found.failure.problems))
  return found.value
}
const problems = async (
  env: Record<string, string>,
  platform: 'node' | 'cloudflare' = 'node',
): Promise<readonly string[]> => {
  const found = await readVariables(env, platform)
  return found.ok ? [] : found.failure.problems
}

describe('the variables of a server', () => {
  test('three are enough, and an empty one is one that is not set', async () => {
    expect(await read({ ...RIGHT, PORT: '', WICA_SIGN_IN: '' })).toMatchObject({
      url: 'https://wica.example.org',
      databaseUrl: RIGHT.WICA_DATABASE_URL,
      port: 3000,
      interfaceAddress: '',
      signIn: { way: 'wica' },
    })
    const other = await read({
      ...RIGHT,
      PORT: '8080',
      WICA_URL: 'http://localhost:8080/',
      WICA_INTERFACE_URL: 'https://wica.app/space/',
    })
    expect(other).toMatchObject({
      url: 'http://localhost:8080',
      port: 8080,
      interfaceAddress: 'https://wica.app/space',
    })
  })

  test('Cloudflare needs no database and no port', async () => {
    const { WICA_DATABASE_URL: _, ...rest } = RIGHT
    expect(await problems({ ...rest, PORT: 'x' }, 'cloudflare')).toEqual([])
    expect(await problems(rest)).toHaveLength(1)
  })

  test('the master key is followed by those it replaced', async () => {
    const before = await read(RIGHT)
    const wrapped = await before.masterKey.wrap(crypto.getRandomValues(new Uint8Array(32)))
    if (!wrapped.ok) throw new Error('not wrapped')
    const after = await read({ ...RIGHT, WICA_MASTER_KEY: `${key('n')}, ${key('k')}` })
    expect((await after.masterKey.unwrap(wrapped.value)).ok).toBe(true)
    const alone = await read({ ...RIGHT, WICA_MASTER_KEY: key('n') })
    expect((await alone.masterKey.unwrap(wrapped.value)).ok).toBe(false)
  })

  test('every wrong one is told at once, in the order of the list, and no value is repeated', async () => {
    const wrong = {
      WICA_URL: 'wica.example.org',
      WICA_DATABASE_URL: 'mysql://root:hunter2@db/wica',
      WICA_MASTER_KEY: 'hunter2',
      PORT: '99999',
      WICA_INTERFACE_URL: 'ftp://wica.app',
      WICA_SIGN_IN: 'sso',
      WICA_SSO_URL: 'id.example.org',
      WICA_SSO_CLIENT_SECRET: 'hunter2',
    }
    const told = await problems(wrong)
    expect(told.map((it) => it.split(' ')[0])).toEqual([
      'WICA_URL',
      'WICA_DATABASE_URL',
      'PORT',
      'WICA_MASTER_KEY',
      'WICA_INTERFACE_URL',
      'WICA_SSO_URL',
      'WICA_SSO_CLIENT_ID',
    ])
    expect(told.join('\n')).not.toContain('hunter2')
    expect(wrongStart(told)).toStartWith('Wica cannot start: 7 things are wrong')
    for (const sentence of told) expect(sentence).toMatch(/ (Give|Set) .+\.$/u)
  })

  test('nothing set asks for what is needed, and people then come in by Wica itself', async () => {
    expect((await problems({})).map((it) => it.split(' ').slice(0, 4).join(' '))).toEqual([
      'WICA_URL is not set.',
      'WICA_DATABASE_URL is not set.',
      'WICA_MASTER_KEY is not set.',
    ])
  })

  test('an SSO is reached over https, except on this computer', async () => {
    for (const url of [
      'http://id.example.org',
      'http://10.0.0.4:8080',
      'http://localhost.evil.test',
    ])
      expect(await problems({ ...RIGHT, ...SSO, WICA_SSO_URL: url })).toEqual([
        expect.stringContaining('the https address'),
      ])
    for (const url of ['http://localhost:8080/realms/a', 'http://127.0.0.1:8080', 'http://[::1]'])
      expect(await problems({ ...RIGHT, ...SSO, WICA_SSO_URL: url })).toEqual([])
  })

  test('an SSO needs all of its three, and they do nothing without it', async () => {
    expect((await read({ ...RIGHT, ...SSO })).signIn).toEqual({
      way: 'sso',
      url: 'https://id.example.org/realms/team',
      clientId: 'wica',
      clientSecret: 'hunter3',
    })
    // One missing would leave a Wica nobody can enter, so it does not start.
    for (const name of ['WICA_SSO_URL', 'WICA_SSO_CLIENT_ID', 'WICA_SSO_CLIENT_SECRET'] as const) {
      const told = await problems({ ...RIGHT, ...SSO, [name]: '' })
      expect(told).toHaveLength(1)
      expect(told[0]).toStartWith(`${name} is not set. Give `)
    }
    // Set without the switch, whoever set them believes that the SSO guards this Wica.
    const { WICA_SIGN_IN: _, ...idle } = SSO
    for (const way of [{}, { WICA_SIGN_IN: 'wica' }]) {
      const told = await problems({ ...RIGHT, ...idle, ...way })
      expect(told).toHaveLength(3)
      expect(told.join('\n')).not.toContain('hunter3')
      for (const sentence of told) expect(sentence).toContain('Set WICA_SIGN_IN to sso')
    }
  })

  test.each([
    ['WICA_URL', 'https://wica.example.org/space'],
    ['WICA_URL', 'https://wica.example.org/?a=1'],
    ['WICA_URL', 'ftp://wica.example.org'],
    ['WICA_DATABASE_URL', 'postgres:wica'],
    ['WICA_MASTER_KEY', btoa('short')],
    ['WICA_MASTER_KEY', `${key('k')},`],
    ['WICA_SIGN_IN', 'google'],
    ['WICA_SIGN_IN', 'SSO'],
    ['PORT', '0'],
    ['PORT', '80.5'],
    ['WICA_INTERFACE_URL', 'wica.app/space'],
    ['WICA_INTERFACE_URL', 'https://wica.app/space?x=1'],
  ])('%s refuses %s', async (name, given) => {
    const told = await problems({ ...RIGHT, [name]: given })
    expect(told).toHaveLength(1)
    expect(told[0]).toStartWith(`${name} has a value Wica cannot use. Give `)
  })

  test('a variable that is no longer one is named, and those of others are not', () => {
    expect(unknownVariables({ ...RIGHT, WICA_SMTP_HOST: 'x', WICA_FILES: 'y', PATH: 'z' })).toEqual(
      ['WICA_FILES', 'WICA_SMTP_HOST'],
    )
    for (const purpose of Object.values(VARIABLES)) expect(purpose).toEndWith('.')
  })
})
