// The settings of a hosted hub turn its adapters on, and a malformed one stops the start.

import { describe, expect, test } from 'bun:test'
import { openAiEmbeddings } from '../src/agents/adapters/openai-embeddings/embeddings.ts'
import { defaultSuite } from '@workers-intelligence-commons/wica-machine/suites'
import {
  channelsSetting,
  dailyWakesSetting,
  defaultModelSetting,
  embeddingsSetting,
  machineSuiteSetting,
  instanceSetting,
  masterKeySetting,
  pricesSetting,
  providerSignIns,
  scimSetting,
} from '../src/platform/settings.ts'

const now = () => new Date()

describe('the settings of a hosted hub', () => {
  test('read the daily wake-ups, the default model and the machine suite, or stop the start', () => {
    expect(dailyWakesSetting({})).toBe(100)
    expect(dailyWakesSetting({ WICA_DAILY_WAKES: '20' })).toBe(20)
    expect(() => dailyWakesSetting({ WICA_DAILY_WAKES: 'twenty' })).toThrow(
      'WICA_DAILY_WAKES must be a whole number',
    )
    expect(() => defaultModelSetting({ WICA_MODEL_URL: 'https://m.example/v1' })).toThrow(
      'WICA_MODEL is not set',
    )
    expect(
      defaultModelSetting({ WICA_MODEL_URL: 'https://m.example/v1', WICA_MODEL: 'm' }),
    ).toEqual({ baseUrl: 'https://m.example/v1', model: 'm' })
    expect(machineSuiteSetting({}, [defaultSuite])).toBe(defaultSuite)
    expect(() => machineSuiteSetting({ WICA_MACHINE_SUITE: 'none' }, [defaultSuite])).toThrow(
      'WICA_MACHINE_SUITE names no suite this hub runs: none',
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
    expect(scimSetting({ WICA_SCIM_TOKEN: 't', WICA_SCIM_METHOD: 'oidc' })).toEqual({
      token: 't',
      method: 'oidc',
    })
  })

  test('make the hub the official instance only with its texts', () => {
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
    expect(channelsSetting({}, now).map((c) => c.channel)).toEqual(['ntfy'])
    const vapid = {
      WICA_VAPID_PUBLIC_KEY: 'p',
      WICA_VAPID_PRIVATE_KEY: 'k',
      WICA_VAPID_SUBJECT: 'mailto:ops@example.org',
    }
    expect(channelsSetting(vapid, now).map((c) => c.channel)).toEqual(['ntfy', 'web-push'])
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
