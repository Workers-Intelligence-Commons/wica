import { describe, expect, test } from 'bun:test'
import { sqliteConsentStore } from '../src/consent/adapters/sqlite/store.ts'
import { consentStoreConformance } from '../src/consent/conformance.ts'
import { createConsents } from '../src/consent/consents.ts'
import type { ConsentText, Consents, Instance } from '../src/consent/port.ts'
import { databases } from './storage.ts'

consentStoreConformance(databases)

const terms: ConsentText = { id: 'terms', version: '2026-12', title: 'Terms', body: 'v1' }
const contribution: ConsentText = {
  id: 'contribution',
  version: '1',
  title: 'Contribute to the commons',
  body: 'CC0',
}
const official: Instance = { kind: 'official', texts: [terms], contribution }
const at = new Date('2026-12-05T10:00:00Z')
const later = new Date('2026-12-06T10:00:00Z')

async function open(instance: Instance) {
  const { db, close } = await databases.sqlite()
  const store = sqliteConsentStore(db)
  return { store, consents: (i: Instance): Consents => createConsents(store, i), instance, close }
}

describe('consents on the official instance', () => {
  test('asks for a text until its current version is accepted, and again when it changes', async () => {
    const { consents, close } = await open(official)
    const wica = consents(official)
    expect(await wica.pending('ada')).toEqual({ ok: true, value: [terms] })
    expect(await wica.accept('ada', 'terms', terms.version, at)).toEqual({
      ok: true,
      value: undefined,
    })
    expect(await wica.pending('ada')).toEqual({ ok: true, value: [] })

    const newTerms = { ...terms, version: '2027-01', body: 'v2' }
    const changed = consents({ ...official, texts: [newTerms] })
    expect(await changed.pending('ada')).toEqual({ ok: true, value: [newTerms] })
    expect(await changed.accept('ada', 'terms', terms.version, later)).toEqual({
      ok: false,
      failure: { _tag: 'OutdatedVersion', current: newTerms },
    })
    await changed.accept('ada', 'terms', newTerms.version, later)
    expect(await changed.pending('ada')).toEqual({ ok: true, value: [] })
    await close()
  })

  test('refuses an answer to a text Wica does not hold', async () => {
    const { consents, close } = await open(official)
    expect(await consents(official).accept('ada', 'other', '1', at)).toEqual({
      ok: false,
      failure: { _tag: 'UnknownText', consentId: 'other' },
    })
    await close()
  })

  test('the contributor setting is the acceptance of the current contributor text', async () => {
    const { consents, close } = await open(official)
    const wica = consents(official)
    expect(await wica.contributor('ada')).toEqual({
      ok: true,
      value: { shown: true, on: false, text: contribution },
    })
    await wica.accept('ada', 'contribution', '1', at)
    expect(await wica.contributor('ada')).toEqual({
      ok: true,
      value: { shown: true, on: true, text: contribution },
    })
    // A new contributor text turns contributing off until the person accepts it.
    const next = { ...contribution, version: '2' }
    expect(await consents({ ...official, contribution: next }).contributor('ada')).toEqual({
      ok: true,
      value: { shown: true, on: false, text: next },
    })
    await wica.withdraw('ada', 'contribution', later)
    const off = await wica.contributor('ada')
    expect(off.ok && off.value.shown && off.value.on).toBe(false)
    await close()
  })

  test('marks a conversation only while its person contributes, and keeps the first mark', async () => {
    const { consents, close } = await open(official)
    const wica = consents(official)
    expect(await wica.markContributed('c1', 'ada', at)).toEqual({
      ok: false,
      failure: { _tag: 'NotContributor' },
    })
    expect(await wica.contribution('c1')).toEqual({ ok: true, value: null })

    await wica.accept('ada', 'contribution', '1', at)
    const mark = { conversationId: 'c1', personId: 'ada', version: '1', contributedAt: at }
    expect(await wica.markContributed('c1', 'ada', at)).toEqual({ ok: true, value: mark })
    expect(await wica.markContributed('c1', 'ada', later)).toEqual({ ok: true, value: mark })

    // A CC0 dedication cannot be withdrawn: turning contributing off keeps the mark.
    await wica.withdraw('ada', 'contribution', later)
    expect(await wica.contribution('c1')).toEqual({ ok: true, value: mark })
    expect((await wica.markContributed('c2', 'ada', later)).ok).toBe(false)
    await close()
  })
})

describe('consents on a self-hosted instance', () => {
  const selfHosted: Instance = { kind: 'self-hosted' }

  test('asks for nothing and has no contributor setting', async () => {
    const { consents, close } = await open(selfHosted)
    const wica = consents(selfHosted)
    expect(await wica.pending('ada')).toEqual({ ok: true, value: [] })
    expect(await wica.contributor('ada')).toEqual({ ok: true, value: { shown: false } })
    expect(await wica.accept('ada', 'contribution', '1', at)).toEqual({
      ok: false,
      failure: { _tag: 'UnknownText', consentId: 'contribution' },
    })
    await close()
  })

  test('neither marks conversations nor shows marks', async () => {
    const { consents, store, close } = await open(selfHosted)
    // A mark left by a time Wica was the official instance stays hidden.
    await store.contribute({
      conversationId: 'c1',
      personId: 'ada',
      version: '1',
      contributedAt: at,
    })
    const wica = consents(selfHosted)
    const notOfficial = { ok: false, failure: { _tag: 'NotOfficialInstance' } } as const
    expect(await wica.markContributed('c1', 'ada', at)).toEqual(notOfficial)
    expect(await wica.contribution('c1')).toEqual(notOfficial)
    await close()
  })
})
