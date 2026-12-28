import { describe, expect, test } from 'bun:test'
import { sqliteConsentStore } from '../src/consent/adapters/sqlite/store.ts'
import { consentStoreConformance } from '../src/consent/conformance.ts'
import { createConsents } from '../src/consent/consents.ts'
import type { ConsentText, Consents, Instance } from '../src/consent/port.ts'
import { databases, peopled } from './storage.ts'

consentStoreConformance(databases)

const terms: ConsentText = { id: 'terms', version: '2026-12', title: 'Terms', body: 'v1' }
const official: Instance = { kind: 'official', texts: [terms] }
const at = new Date('2026-12-05T10:00:00Z')
const later = new Date('2026-12-06T10:00:00Z')

async function open(instance: Instance) {
  const { db, close } = await peopled.sqlite()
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
})

describe('consents on a self-hosted instance', () => {
  const selfHosted: Instance = { kind: 'self-hosted' }

  test('asks for nothing and takes no answer', async () => {
    const { consents, close } = await open(selfHosted)
    const wica = consents(selfHosted)
    expect(await wica.pending('ada')).toEqual({ ok: true, value: [] })
    expect(await wica.answers('ada')).toEqual({ ok: true, value: [] })
    expect(await wica.accept('ada', 'terms', terms.version, at)).toEqual({
      ok: false,
      failure: { _tag: 'UnknownText', consentId: 'terms' },
    })
    await close()
  })
})
