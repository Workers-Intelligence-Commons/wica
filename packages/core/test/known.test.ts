// The one rule that hides secrets in what a call shows (ADR 0060): Wica hides the values it knows,
// exactly, wherever they appear and in the forms a text gives them, and guesses nothing else.

import { describe, expect, test } from 'bun:test'
import { HIDDEN } from '@workers-intelligence-commons/wica-client/api'
import { declaredHidden } from '../src/secrets/declared.ts'
import { Known, KNOWN_MIN } from '../src/secrets/known.ts'

/** A random text of `length` characters drawn from `alphabet`. */
const random = (length: number, alphabet: string) =>
  Array.from({ length }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('')

const b64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)))

const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.:/=+ \n"\'{}é€'

describe('a value Wica knows', () => {
  test('is hidden in bytes that pass in pieces as in the whole of them', async () => {
    for (let round = 0; round < 300; round++) {
      const secret = random(KNOWN_MIN + Math.floor(Math.random() * 30), ALPHABET)
      const known = Known.of([secret, random(KNOWN_MIN, ALPHABET)])
      const filler = () => random(Math.floor(Math.random() * 50), ALPHABET)
      // Once as it is, once as another form writes it, and once cut short at the end.
      const text = `${filler()}${secret}${filler()}${b64(`a${secret}b`)}${secret}${secret}${filler()}${secret.slice(0, -1)}`
      const whole = new TextEncoder().encode(text)
      const pieces: Uint8Array<ArrayBuffer>[] = []
      for (let at = 0; at < whole.length;) {
        const step = 1 + Math.floor(Math.random() * 12)
        pieces.push(whole.slice(at, at + step))
        at += step
      }
      const hiding = known.stream()
      if (hiding === null) throw new Error('nothing to hide')
      const cut = new ReadableStream<Uint8Array<ArrayBuffer>>({
        start(controller) {
          for (const piece of pieces) controller.enqueue(piece)
          controller.close()
        },
      })
      const passed = new Response(cut.pipeThrough(hiding))
      const shown = new TextDecoder().decode(await passed.arrayBuffer())
      expect(shown).toBe(new TextDecoder().decode(known.bytes(whole)))
      expect(shown).not.toContain(secret)
    }
  })

  test('never stays in a text that holds it, wherever it sits, and the rest stays as written', () => {
    for (let round = 0; round < 500; round++) {
      const secret = random(KNOWN_MIN + Math.floor(Math.random() * 40), ALPHABET)
      const before = random(Math.floor(Math.random() * 60), ALPHABET)
      const after = random(Math.floor(Math.random() * 60), ALPHABET)
      const known = Known.of([secret])
      const shown = known.text(`${before}${secret}${after}`)
      expect([secret, shown.includes(secret)]).toEqual([secret, false])
      expect(shown).toContain(HIDDEN)
      // What does not hold the value is left as it was.
      const plain = `${before}|${after}`
      if (!plain.includes(secret)) expect(known.text(plain)).toBe(plain)
    }
  })

  test('never stays in the forms a text gives it: in an address, in JSON, in base64 anywhere', () => {
    const secret = 'pa ss/wörd+"8€'
    const known = Known.of([secret])
    for (const [form, written] of [
      ['address', `https://x.example/?k=${encodeURIComponent(secret)}`],
      ['JSON', JSON.stringify({ k: secret })],
      ['base64', b64(`user:${secret}`)],
      ['base64 shifted', b64(`ab${secret}cd`)],
    ] as const) {
      const shown = known.text(written)
      expect([form, shown.includes(HIDDEN)]).toEqual([form, true])
    }
  })

  test('never stays at any depth of a value, nor in the name of a field', () => {
    const secret = 'stored-token-0451'
    const shown = Known.of([secret]).value({
      list: [1, { deep: `with ${secret} inside` }],
      [secret]: true,
      count: 3,
    })
    expect(JSON.stringify(shown)).not.toContain(secret)
    expect(shown.count).toBe(3)
  })

  test('never stays in the bytes of a file, text or not', () => {
    const secret = 'stored-token-0451'
    const bytes = new Uint8Array([0x89, 0x50, 0xff, ...new TextEncoder().encode(secret), 0x00])
    const shown = new TextDecoder('latin1').decode(Known.of([secret]).bytes(bytes))
    expect(shown).not.toContain(secret)
    expect(shown).toContain(HIDDEN)
    expect(Known.of(['another-secret-1']).bytes(bytes)).toBe(bytes)
  })
})

describe('what Wica does not know', () => {
  test('passes as written, even when it looks like a key or a password', () => {
    const known = Known.of(['the-only-stored-secret'])
    for (const text of [
      'PGPASSWORD=hunter2-very-secret-pw psql -h db',
      'mysql -phunter2secret',
      'curl -u ada:hunter2secret https://x.example',
      '{"password":"hunter2secret","api_key":"sk-live-abcdefghijklmnop"}',
      'Authorization: Bearer ghp_abcdefghijklmnopqrstuvwxyz0123',
      'https://bucket.example/file?X-Amz-Signature=0123456789abcdef',
    ])
      expect(known.text(text)).toBe(text)
  })

  test('passes as written when the value is too short to tell anything', () => {
    expect(Known.of(['short']).text('a short word')).toBe('a short word')
  })
})

describe('a field a tool declares secret', () => {
  const schema = {
    type: 'object',
    properties: {
      door: { type: 'string' },
      code: { type: 'string', writeOnly: true },
      people: {
        type: 'array',
        items: { type: 'object', properties: { pin: { type: 'string', writeOnly: true } } },
      },
    },
  }

  test('is hidden at any depth, and the other fields stay as written', () => {
    expect(
      declaredHidden(
        { door: 'shed', code: '1234', people: [{ pin: '9', name: 'Ada' }], password: 'pw' },
        schema,
      ),
    ).toEqual({
      door: 'shed',
      code: HIDDEN,
      people: [{ pin: HIDDEN, name: 'Ada' }],
      password: 'pw',
    })
  })

  test('is left alone when it holds nothing, and a tool that declares nothing hides nothing', () => {
    const input = { door: 'shed', code: '' }
    expect(declaredHidden(input, schema)).toBe(input)
    expect(declaredHidden(input, undefined)).toBe(input)
  })
})
