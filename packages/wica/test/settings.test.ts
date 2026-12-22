// The settings of a hosted instance turn its adapters on, and a malformed one stops the start.

import { describe, expect, test } from 'bun:test'
import { openAiEmbeddings } from '../src/agents/adapters/openai-embeddings/embeddings.ts'
import { defaultSuite } from '@workers-intelligence-commons/wica-machine/suites'
import {
  channelsSetting,
  connectorClientsSetting,
  dailyWakesSetting,
  defaultChoiceSetting,
  defaultModelSetting,
  embeddingsSetting,
  guestDailyMessagesSetting,
  interfaceAddressSetting,
  machineSuiteSetting,
  instanceSetting,
  ldapSetting,
  masterKeySetting,
  pricesSetting,
  providerSignIns,
  samlSetting,
  scimSetting,
  smtpSetting,
} from '../src/platform/settings.ts'

const now = () => new Date()

describe('the clients registered with the vendors of Connectors (ADR 0064)', () => {
  test('hold one pair per vendor, all set or none, and ignore empty values', () => {
    expect(connectorClientsSetting({})).toEqual({})
    expect(
      connectorClientsSetting({
        WICA_CONNECTOR_GOOGLE_CLIENT_ID: 'g',
        WICA_CONNECTOR_GOOGLE_CLIENT_SECRET: 'gs',
        WICA_CONNECTOR_ASANA_CLIENT_ID: '',
        WICA_CONNECTOR_ASANA_CLIENT_SECRET: '',
      }),
    ).toEqual({ google: { clientId: 'g', clientSecret: 'gs' } })
    expect(() => connectorClientsSetting({ WICA_CONNECTOR_GITHUB_CLIENT_ID: 'x' })).toThrow(
      'WICA_CONNECTOR_GITHUB_CLIENT_SECRET must be set with the others',
    )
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

describe('the settings of a hosted instance', () => {
  test("read the instance's default model and its thinking level (ADR 0065), or stop the start", () => {
    expect(defaultChoiceSetting({})).toBeNull()
    expect(defaultChoiceSetting({ WICA_DEFAULT_MODEL: 'openrouter/qwen/qwen4-35b-a3b' })).toEqual({
      model: 'openrouter/qwen/qwen4-35b-a3b',
      reasoning: null,
    })
    expect(
      defaultChoiceSetting({ WICA_DEFAULT_MODEL: 'test/replies', WICA_DEFAULT_REASONING: 'high' }),
    ).toEqual({ model: 'test/replies', reasoning: 'high' })
    expect(() =>
      defaultChoiceSetting({ WICA_DEFAULT_MODEL: 'test/replies', WICA_DEFAULT_REASONING: 'loud' }),
    ).toThrow('WICA_DEFAULT_REASONING names no thinking level: loud')
    expect(() => defaultChoiceSetting({ WICA_DEFAULT_MODEL: 'qwen' })).toThrow(
      'WICA_DEFAULT_MODEL must name a model as <provider>/<model>',
    )
    expect(() => defaultChoiceSetting({ WICA_DEFAULT_REASONING: 'high' })).toThrow(
      'WICA_DEFAULT_REASONING needs WICA_DEFAULT_MODEL',
    )
  })

  test('read the daily wake-ups, the optional default model and the machine suite, or stop the start', () => {
    expect(dailyWakesSetting({})).toBe(100)
    expect(dailyWakesSetting({ WICA_DAILY_WAKES: '20' })).toBe(20)
    expect(() => dailyWakesSetting({ WICA_DAILY_WAKES: 'twenty' })).toThrow(
      'WICA_DAILY_WAKES must be a whole number',
    )
    expect(defaultModelSetting({})).toBeNull()
    expect(() => defaultModelSetting({ WICA_MODEL_URL: 'https://m.example/v1' })).toThrow(
      'WICA_MODEL is not set',
    )
    expect(() => defaultModelSetting({ WICA_MODEL: 'm' })).toThrow('WICA_MODEL_URL is not set')
    expect(
      defaultModelSetting({ WICA_MODEL_URL: 'https://m.example/v1', WICA_MODEL: 'm' }),
    ).toEqual({ baseUrl: 'https://m.example/v1', model: 'm' })
    expect(machineSuiteSetting({}, [defaultSuite])).toBe(defaultSuite)
    expect(() => machineSuiteSetting({ WICA_MACHINE_SUITE: 'none' }, [defaultSuite])).toThrow(
      'WICA_MACHINE_SUITE names no suite this server runs: none',
    )
  })

  test('turn on each sign-in method whose client is set, and refuse a half-set one', () => {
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
      'WICA_GITHUB_CLIENT_SECRET must be set with the others',
    )
    // The Connectors' clients are other settings than the identity providers': setting Google's
    // sign-in turns no service of Google on, and the reverse.
    expect(
      connectorClientsSetting({ WICA_GOOGLE_CLIENT_ID: 'g', WICA_GOOGLE_CLIENT_SECRET: 'gs' }),
    ).toEqual({})
    expect(
      providerSignIns({
        WICA_CONNECTOR_GOOGLE_CLIENT_ID: 'c',
        WICA_CONNECTOR_GOOGLE_CLIENT_SECRET: 'cs',
      }),
    ).toEqual([])
    expect(scimSetting({ WICA_SCIM_TOKEN: 't', WICA_SCIM_METHOD: 'oidc' })).toEqual({
      token: 't',
      method: 'oidc',
    })
  })

  test('map the groups of SCIM to roles, name the first admins and count guests, or stop the start', () => {
    const scim = { WICA_SCIM_TOKEN: 't', WICA_SCIM_METHOD: 'oidc' }
    expect(
      scimSetting({
        ...scim,
        WICA_SCIM_GROUPS: JSON.stringify({ Eng: { organization: 'acme', role: 'member' } }),
      }),
    ).toEqual({
      token: 't',
      method: 'oidc',
      groups: { Eng: { organization: 'acme', role: 'member' } },
    })
    for (const groups of ['nope', '[]', '{"Eng":{"organization":"acme","role":"boss"}}'])
      expect(() => scimSetting({ ...scim, WICA_SCIM_GROUPS: groups })).toThrow('WICA_SCIM_GROUPS')
    expect(() => scimSetting({ WICA_SCIM_GROUPS: '{}' })).toThrow(
      'WICA_SCIM_GROUPS needs WICA_SCIM_TOKEN and WICA_SCIM_METHOD',
    )

    expect(guestDailyMessagesSetting({})).toBeNull()
    expect(guestDailyMessagesSetting({ WICA_GUEST_DAILY_MESSAGES: '5' })).toBe(5)
    expect(() => guestDailyMessagesSetting({ WICA_GUEST_DAILY_MESSAGES: '-1' })).toThrow(
      'WICA_GUEST_DAILY_MESSAGES must be a whole number',
    )
  })

  test('make Wica the official instance only with its texts', () => {
    expect(instanceSetting({})).toEqual({ kind: 'self-hosted' })
    const text = { id: 'terms', version: '1', title: 'Terms', body: 'Be kind.' }
    const contribution = { id: 'contributor', version: '1', title: 'Give', body: 'CC0.' }
    expect(
      instanceSetting({ WICA_OFFICIAL_INSTANCE: JSON.stringify({ texts: [text], contribution }) }),
    ).toEqual({ kind: 'official', texts: [text], contribution })
    expect(() => instanceSetting({ WICA_OFFICIAL_INSTANCE: '{"texts":[]}' })).toThrow(
      'WICA_OFFICIAL_INSTANCE must hold texts and a contribution text',
    )
  })

  test('add Web Push to ntfy once its keys are set, and read prices and the master key', () => {
    expect(channelsSetting({}, now, null).map((c) => c.channel)).toEqual(['ntfy'])
    const vapid = {
      WICA_VAPID_PUBLIC_KEY: 'p',
      WICA_VAPID_PRIVATE_KEY: 'k',
      WICA_VAPID_SUBJECT: 'mailto:ops@example.org',
    }
    expect(channelsSetting(vapid, now, null).map((c) => c.channel)).toEqual(['ntfy', 'web-push'])
    expect(pricesSetting({ WICA_PRICE_OUTPUT: '4' })).toEqual({
      input: 1,
      output: 4,
      cacheRead: 1,
      cacheWrite: 1,
    })
    expect(() => pricesSetting({ WICA_PRICE_INPUT: 'cheap' })).toThrow('WICA_PRICE_INPUT')
    expect(masterKeySetting({})).toBeNull()
    expect(masterKeySetting({ WICA_MASTER_KEY: btoa('k'.repeat(32)) })).not.toBeNull()
    expect(() => masterKeySetting({ WICA_MASTER_KEY: 'short' })).toThrow()
    expect(embeddingsSetting({})).toBeNull()
    expect(
      embeddingsSetting({ WICA_EMBEDDINGS_URL: 'https://e.example', WICA_EMBEDDINGS_MODEL: 'm' }),
    ).not.toBeNull()
  })
})

test('ntfy and Web Push post through the fetch the platform limits', async () => {
  const posted: string[] = []
  const outward = (async (url: string | URL | Request) => {
    posted.push(String(url))
    return new Response(null, { status: 201 })
  }) as typeof fetch
  const [ntfy] = channelsSetting({}, now, null, outward)
  const sent = await ntfy!.send(
    { channel: 'ntfy', server: 'http://10.0.0.1', topic: 'alerts', minimum: 'low' },
    { personId: 'ada', agentId: 'a1', title: 'Hi', text: 'Hello', urgency: 'normal' },
  )
  expect(sent.ok).toBe(true)
  expect(posted).toEqual(['http://10.0.0.1/alerts'])
})

describe('email (ADR 0021)', () => {
  const sender = { send: async () => ({ ok: true as const, value: undefined }) }

  test('adds the email channel once the platform has a sender', () => {
    expect(channelsSetting({}, now, sender).map((c) => c.channel)).toEqual(['ntfy', 'email'])
  })

  test('reads the SMTP server, encrypted with STARTTLS unless the operator says otherwise', () => {
    expect(smtpSetting({ WICA_EMAIL_FROM: 'wica@example.org' })).toBeNull()
    expect(
      smtpSetting({ WICA_SMTP_HOST: 'smtp.example.org', WICA_EMAIL_FROM: 'wica@example.org' }),
    ).toEqual({ host: 'smtp.example.org', from: 'wica@example.org', security: 'starttls' })
    expect(
      smtpSetting({
        WICA_SMTP_HOST: 'smtp.example.org',
        WICA_SMTP_PORT: '465',
        WICA_SMTP_SECURITY: 'tls',
        WICA_SMTP_USER: 'wica',
        WICA_SMTP_PASSWORD: 'secret',
        WICA_EMAIL_FROM: 'Wica <wica@example.org>',
      }),
    ).toEqual({
      host: 'smtp.example.org',
      port: 465,
      security: 'tls',
      user: 'wica',
      password: 'secret',
      from: 'Wica <wica@example.org>',
    })
  })

  test('stops the start on a half-set or malformed SMTP setting, naming it', () => {
    const host = { WICA_SMTP_HOST: 'smtp.example.org', WICA_EMAIL_FROM: 'wica@example.org' }
    expect(() => smtpSetting({ WICA_SMTP_HOST: 'smtp.example.org' })).toThrow(
      'WICA_EMAIL_FROM must be set with WICA_SMTP_HOST',
    )
    expect(() => smtpSetting({ WICA_SMTP_USER: 'wica', WICA_EMAIL_FROM: 'a@b.c' })).toThrow(
      'WICA_SMTP_HOST must be set with the others',
    )
    expect(() => smtpSetting({ ...host, WICA_SMTP_USER: 'wica' })).toThrow(
      'WICA_SMTP_USER and WICA_SMTP_PASSWORD are set together or not at all',
    )
    expect(() => smtpSetting({ ...host, WICA_SMTP_PORT: '0' })).toThrow(
      'WICA_SMTP_PORT must be a port number',
    )
    expect(() => smtpSetting({ ...host, WICA_SMTP_SECURITY: 'ssl' })).toThrow(
      'WICA_SMTP_SECURITY must be starttls, tls or none',
    )
  })
})

describe('embeddings over an OpenAI-compatible endpoint', () => {
  // What every adapter of the port does is in its conformance suite; this is the API's request.
  test('give one vector per text, in the order of the texts', async () => {
    const asked: unknown[] = []
    const embeddings = openAiEmbeddings({
      baseUrl: 'https://e.example/v1/',
      model: 'small',
      apiKey: 'key',
      fetch: (async (url: string, init: RequestInit) => {
        asked.push([
          url,
          new Headers(init.headers).get('authorization'),
          JSON.parse(String(init.body)),
        ])
        return Response.json({
          data: [
            { index: 1, embedding: [0, 1] },
            { index: 0, embedding: [1, 0] },
          ],
        })
      }) as unknown as typeof fetch,
    })
    expect(await embeddings.embed(['a', 'b'])).toEqual({
      ok: true,
      value: [
        [1, 0],
        [0, 1],
      ],
    })
    expect(asked).toEqual([
      ['https://e.example/v1/embeddings', 'Bearer key', { model: 'small', input: ['a', 'b'] }],
    ])
  })
})

test("WICA_INTERFACE_URL is the interface's origin and base path, without a last slash", () => {
  expect(interfaceAddressSetting({})).toBe('')
  expect(interfaceAddressSetting({ WICA_INTERFACE_URL: 'https://wica.app/space/' })).toBe(
    'https://wica.app/space',
  )
  expect(interfaceAddressSetting({ WICA_INTERFACE_URL: 'https://wica.example' })).toBe(
    'https://wica.example',
  )
  for (const wrong of ['wica.app/space', 'ftp://wica.app', 'https://wica.app/space?x=1'])
    expect(() => interfaceAddressSetting({ WICA_INTERFACE_URL: wrong })).toThrow(
      'WICA_INTERFACE_URL',
    )
})
