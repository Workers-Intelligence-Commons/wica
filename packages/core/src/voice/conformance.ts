// The behavior every provider of voices promises (ADR 0103), against a server that answers as the
// provider's documentation says. What no such test shows is whether the real one still answers so.

import { describe, expect, test } from 'bun:test'
import type { VoiceProvider } from './port.ts'

export type VoiceServer = {
  /** The provider, whose requests go to `answer`. */
  readonly provider: (answer: typeof fetch) => VoiceProvider
  /** The answers of its documentation. */
  readonly written: (text: string) => Response
  readonly said: (sound: string) => Response
  /** What it answers to anything asked besides, such as which voices it has. */
  readonly besides: (request: Request) => Response | null
  /** The words that a request asks to say, and the sound that one asks to write down. */
  readonly textIn: (request: Request) => Promise<string>
  readonly recordingIn: (request: Request) => Promise<Blob>
}

const cut = () => {
  throw new TypeError('the line was cut')
}

export function voiceConformance(name: string, server: VoiceServer): void {
  const KEY = 'sk-of-someone'
  const recording = new Uint8Array([1, 2, 3])
  const never = new AbortController().signal

  /** The provider over `answer`, and every request that is paid for. */
  function over(answer: (request: Request) => Response | Promise<Response>) {
    const paid: Request[] = []
    const provider = server.provider((async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init)
      expect(new URL(request.url).protocol).toBe('https:')
      expect(request.url).not.toContain(KEY)
      const besides = server.besides(request.clone() as Request)
      if (besides !== null) return besides
      paid.push(request.clone() as Request)
      return answer(request)
    }) as typeof fetch)
    const run = (part: 'dictation' | 'reading', signal = never) =>
      part === 'dictation'
        ? provider.dictation!.write(KEY, recording, signal)
        : provider.reading!.say(KEY, 'Good morning.', 'fr', signal)
    return { provider, paid, run }
  }
  const { provider } = over(() => new Response())
  const parts = (['dictation', 'reading'] as const).filter((part) => provider[part] !== null)

  describe(`${name}, a provider of voices`, () => {
    test('has a part at least, each at a price', () => {
      expect(parts.length).toBeGreaterThan(0)
      if (provider.dictation) expect(provider.dictation.perMinute).toBeGreaterThan(0)
      if (provider.reading) expect(provider.reading.perMillion).toBeGreaterThan(0)
    })

    test.if(parts.includes('dictation'))('writes down the recording it is given', async () => {
      const { run, paid } = over(() => server.written(' Water the beans. '))
      expect(await run('dictation')).toEqual({ ok: true, value: 'Water the beans.' })
      expect(paid).toHaveLength(1)
      const sent = await server.recordingIn(paid[0]!)
      expect([...new Uint8Array(await sent.arrayBuffer())]).toEqual([...recording])
      expect(await over(() => server.written('')).run('dictation')).toEqual({ ok: true, value: '' })
    })

    test.if(parts.includes('reading'))('says the text it is given, and nothing else', async () => {
      const { run, paid } = over(() => server.said('sound'))
      const said = await run('reading')
      expect(said.ok && new TextDecoder().decode(said.value as Uint8Array)).toBe('sound')
      expect(paid).toHaveLength(1)
      expect(await server.textIn(paid[0]!)).toBe('Good morning.')
    })

    for (const part of parts) {
      test(`${part}: a refusal says that nothing was paid`, async () => {
        for (const [status, why] of [
          [401, 'key'],
          [429, 'busy'],
          [422, 'other'],
          [503, 'other'],
        ] as const)
          expect(await over(() => new Response('no', { status })).run(part)).toEqual({
            ok: false,
            failure: { _tag: 'Refused', why, status },
          })
      })

      test(`${part}: a call that may have been paid is lost, never refused`, async () => {
        for (const answer of [cut, () => new Response('{'), () => Response.json({ other: 1 })])
          expect(await over(answer).run(part)).toMatchObject({
            ok: false,
            failure: { _tag: 'Lost' },
          })
      })

      test(`${part}: ends when its caller gives up`, async () => {
        const held = over(
          (request) =>
            new Promise((_, reject) =>
              request.signal.addEventListener('abort', () => reject(new Error('given up'))),
            ),
        )
        expect((await held.run(part, AbortSignal.timeout(20))).ok).toBe(false)
      })
    }
  })
}
