// The variables a Wica starts from (ADR 0080): right ones give what they say, and wrong ones are told
// all at once, each in a sentence that names the variable and says what is accepted.

import { describe, expect, test } from 'bun:test'
import {
  ldapSetting,
  providerSignIns,
  samlSetting,
  scimSetting,
} from '../../src/platform/sign-in-variables.ts'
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
  WICA_ACCOUNTS_SECRET: 'a'.repeat(32),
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
  test('four are enough, and an empty one is one that is not set', async () => {
    expect(await read({ ...RIGHT, PORT: '', WICA_GOOGLE_CLIENT_ID: '' })).toMatchObject({
      url: 'https://wica.example.org',
      databaseUrl: RIGHT.WICA_DATABASE_URL,
      port: 3000,
      interfaceAddress: '',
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
      WICA_GITHUB_CLIENT_ID: 'gh',
      WICA_OIDC_ISSUER: 'https://id.example.org',
      WICA_SCIM_GROUPS: '{}',
    }
    const told = await problems(wrong)
    expect(told.map((it) => it.split(' ')[0])).toEqual([
      'WICA_URL',
      'WICA_DATABASE_URL',
      'PORT',
      'WICA_MASTER_KEY',
      'WICA_INTERFACE_URL',
      'WICA_GITHUB_CLIENT_SECRET',
      'WICA_OIDC_CLIENT_ID',
      'WICA_SCIM_GROUPS',
    ])
    expect(told.join('\n')).not.toContain('hunter2')
    expect(wrongStart(told)).toStartWith('Wica cannot start: 8 things are wrong')
    for (const sentence of told) expect(sentence).toMatch(/ (Give|Set) .+\.$/u)
  })

  test('nothing set asks for what is needed, a way to sign in included', async () => {
    expect((await problems({})).map((it) => it.split(' ').slice(0, 4).join(' '))).toEqual([
      'WICA_URL is not set.',
      'WICA_DATABASE_URL is not set.',
      'WICA_MASTER_KEY is not set.',
      'WICA_ACCOUNTS_SECRET is not set,',
    ])
    const { WICA_ACCOUNTS_SECRET: _, ...rest } = RIGHT
    const directory = { WICA_SAML_METADATA: '<EntityDescriptor/>' }
    expect(await problems({ ...rest, ...directory })).toEqual([])
  })

  test.each([
    ['WICA_URL', 'https://wica.example.org/space'],
    ['WICA_URL', 'https://wica.example.org/?a=1'],
    ['WICA_URL', 'ftp://wica.example.org'],
    ['WICA_DATABASE_URL', 'postgres:wica'],
    ['WICA_MASTER_KEY', btoa('short')],
    ['WICA_MASTER_KEY', `${key('k')},`],
    ['WICA_ACCOUNTS_SECRET', 'short'],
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

describe('the sign-in through an identity provider', () => {
  test('each whose client is set is on, and a half-set one says what goes with it', () => {
    expect(providerSignIns({})).toEqual([])
    const methods = providerSignIns({
      WICA_GOOGLE_CLIENT_ID: 'g',
      WICA_GOOGLE_CLIENT_SECRET: 'gs',
      WICA_OIDC_ISSUER: 'https://id.example.org',
      WICA_OIDC_CLIENT_ID: 'o',
      WICA_OIDC_LABEL: 'Acme',
    })
    expect(methods.map((m) => [m.id, m.label])).toEqual([
      ['google', 'Google'],
      ['oidc', 'Acme'],
    ])
    expect(() => providerSignIns({ WICA_GITHUB_CLIENT_ID: 'x' })).toThrow(
      'WICA_GITHUB_CLIENT_SECRET is missing, while WICA_GITHUB_CLIENT_ID is set: these go together. Set WICA_GITHUB_CLIENT_ID and WICA_GITHUB_CLIENT_SECRET, or none of them.',
    )
  })

  test('SCIM maps the groups of the directory to roles', () => {
    const scim = { WICA_SCIM_TOKEN: 't', WICA_SCIM_METHOD: 'oidc' }
    expect(scimSetting(scim)).toEqual({ token: 't', method: 'oidc' })
    const groups = { Eng: { organization: 'acme', role: 'member' } }
    expect(scimSetting({ ...scim, WICA_SCIM_GROUPS: JSON.stringify(groups) })).toEqual({
      token: 't',
      method: 'oidc',
      groups,
    } as never)
    for (const wrong of ['nope', '[]', '{"Eng":{"organization":"acme","role":"boss"}}'])
      expect(() => scimSetting({ ...scim, WICA_SCIM_GROUPS: wrong })).toThrow('WICA_SCIM_GROUPS')
  })
})

describe('the sign-in through a company directory', () => {
  test('turns LDAP on with its whole connection, and stops the start on a part missing', () => {
    expect(ldapSetting({})).toBeNull()
    const ldap = {
      WICA_LDAP_URL: 'ldaps://ldap.acme.example',
      WICA_LDAP_BIND_DN: 'cn=wica,dc=acme',
      WICA_LDAP_BIND_PASSWORD: 'secret',
      WICA_LDAP_BASE_DN: 'ou=people,dc=acme',
    }
    expect(ldapSetting(ldap)).toEqual({
      url: 'ldaps://ldap.acme.example',
      bindDn: 'cn=wica,dc=acme',
      bindPassword: 'secret',
      baseDn: 'ou=people,dc=acme',
      label: 'Directory',
    })
    expect(
      ldapSetting({ ...ldap, WICA_LDAP_USER_ATTRIBUTE: 'sAMAccountName', WICA_LDAP_LABEL: 'Acme' }),
    ).toMatchObject({ userAttribute: 'sAMAccountName', label: 'Acme' })
    const { WICA_LDAP_BASE_DN: _, ...withoutBase } = ldap
    expect(() => ldapSetting(withoutBase)).toThrow('WICA_LDAP_BASE_DN')
  })

  test('turns SAML on with the identity provider metadata', () => {
    expect(samlSetting({})).toBeNull()
    expect(samlSetting({ WICA_SAML_METADATA: '<EntityDescriptor/>' })).toEqual({
      metadata: '<EntityDescriptor/>',
      label: 'Single sign-on',
    })
    expect(samlSetting({ WICA_SAML_METADATA: '<x/>', WICA_SAML_LABEL: 'Acme' })?.label).toBe('Acme')
    expect(() => samlSetting({ WICA_SAML_LABEL: 'Acme' })).toThrow('WICA_SAML_METADATA')
  })
})
