// What a person reads when a model call failed: one plain sentence, with the provider's own words
// kept for whoever asks for them.

import { describe, expect, test } from 'bun:test'
import { SPENDING_STOPS } from '@workers-intelligence-commons/wica-client/api'
import { failureWords } from '../src/conversation/failure-words.ts'

const said = (error: string) => failureWords(error).text

describe('a model failure in the conversation', () => {
  test('says in plain words that the provider refused the key', () => {
    expect(
      said(
        '401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
      ),
    ).toBe('The provider refused the key.')
    expect(said('Incorrect API key provided: sk-wrong***1234.')).toContain('refused the key')
  })

  test('names the provider when the page knows it, and points a refused key to Settings, not to resuming', () => {
    const words = failureWords('401 {"error":{"type":"authentication_error"}}', 'Anthropic')
    expect(words.text).toBe('Anthropic refused the key.')
    expect(words.fix).toBe('settings')
    expect(failureWords('529 Overloaded', 'Anthropic').fix).toBe('resume')
    expect(failureWords('400 context_length_exceeded').fix).toBe('none')
  })

  test('begins a sentence with a capital, and has none in the middle of one', () => {
    const who = 'an admin of Acme'
    expect(failureWords(SPENDING_STOPS.bankEmpty, undefined, who).todo).toStartWith('An admin of')
    expect(failureWords(SPENDING_STOPS.bankClosed, undefined, who).todo).toContain(`ask ${who}.`)
  })

  test('tells a limit, a provider down and a lost connection apart', () => {
    expect(
      said('429 {"error":{"type":"rate_limit_error","message":"30,000 input tokens per minute"}}'),
    ).toContain('slow down')
    expect(
      said('529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'),
    ).toContain('busy or down')
    expect(said('fetch failed: getaddrinfo ENOTFOUND api.anthropic.com')).toContain(
      'could not reach',
    )
    expect(said('Connection error.')).toContain('could not reach')
  })

  test('says a conversation is too long for its model', () => {
    expect(said('400 {"error":{"code":"context_length_exceeded"}}')).toContain(
      'too long for this model',
    )
  })

  test("never shows the harness's own words", () => {
    expect(said('the model adapter crashed')).toBe('Something went wrong inside Wica.')
  })

  test('keeps what the provider wrote for whoever asks', () => {
    const raw = '529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'
    expect(failureWords(raw).detail).toBe(raw)
    expect(failureWords('Something unheard of').text).toBe('The model could not answer.')
  })
})

describe('a sign-in to a provider that did not finish', () => {
  test("says in daily words why, never the library's own", async () => {
    const { signInReason } = await import('../src/failures.ts')
    expect(signInReason('OAuth state mismatch')).toBe(
      'The code did not match this sign-in. Copy the whole code again, or start again.',
    )
    expect(signInReason('400 {"error":"server_error"}')).toBe(
      'The provider did not accept the sign-in. Start again.',
    )
    expect(signInReason('The account has no subscription.')).toBe(
      'The account has no subscription.',
    )
  })
})

describe('the page a provider sends the browser back to', () => {
  const openai = { id: 'openai', name: 'OpenAI' }

  test('says the provider is connected, and that the page can be closed', async () => {
    const { signInBackWords } = await import('../src/failures.ts')
    const words = signInBackWords({ provider: openai, end: { type: 'done' } })
    expect(words.title).toBe('OpenAI is connected')
    expect(words.next).toBe('You can close this page and go back to Wica.')
    expect(words.failed).toBe(false)
  })

  test('says the person refused, apart from the provider refusing', async () => {
    const { signInBackWords } = await import('../src/failures.ts')
    for (const reason of [
      'You did not allow Wica to use ChatGPT.',
      'Claude did not link your organization: access_denied.',
    ]) {
      const words = signInBackWords({
        provider: openai,
        end: { type: 'failed', code: 'refused', reason },
      })
      expect(words.title).toBe('You did not connect OpenAI')
      expect(words.failed).toBe(true)
    }
  })

  test('says that ChatGPT refusing the code most often means no paid plan, and points to an API key, in the window too', async () => {
    const { signInBackWords, signInReason } = await import('../src/failures.ts')
    const reason = 'ChatGPT refused the code: invalid_grant: Invalid authorization code.'
    const words = signInBackWords({
      provider: openai,
      end: { type: 'failed', code: 'refused', reason },
    })
    expect(words.title).toBe('OpenAI is not connected')
    expect(words.said).toContain('no paid ChatGPT plan that lets other apps use it')
    expect(words.next).toContain('API key')
    // The Wica window gives the same reason, and the same other way.
    expect(signInReason(reason)).toStartWith(words.said)
    expect(signInReason(reason)).toContain('OpenAI API key instead')
  })

  test("gives the provider's reason in plain words, never its code", async () => {
    const { signInBackWords } = await import('../src/failures.ts')
    const plain = signInBackWords({
      provider: openai,
      end: {
        type: 'failed',
        code: 'refused',
        reason:
          'ChatGPT did not allow Wica to use your plan. Sign in again and allow it, or use an API key.',
      },
    })
    expect(plain.said).toBe(
      'ChatGPT did not allow Wica to use your plan. Sign in again and allow it, or use an API key.',
    )
    const technical = signInBackWords({
      provider: { id: 'openrouter', name: 'OpenRouter' },
      end: { type: 'failed', code: 'refused', reason: 'OpenRouter refused the code: status 403.' },
    })
    expect(technical.said).toBe('The provider did not accept the sign-in.')
  })

  test('says a sign-in Wica no longer knows has ended, and one still running is finishing', async () => {
    const { signInBackWords } = await import('../src/failures.ts')
    expect(signInBackWords(null).title).toBe('This sign-in has ended')
    expect(
      signInBackWords({
        provider: openai,
        end: { type: 'failed', code: 'expired', reason: 'The sign-in ended.' },
      }).title,
    ).toBe('This sign-in has ended')
    const finishing = signInBackWords({ provider: openai, end: null })
    expect(finishing.title).toBe('Wica is still finishing')
    expect(finishing.next).toContain('Wica window')
  })

  test('says what stopped on a limit or a bank, and what makes it go on', () => {
    const { quota, bankEmpty, bankLow, bankLimit, bankClosed, takenAway } = SPENDING_STOPS
    expect(failureWords(quota)).toMatchObject({ fix: 'credit' })
    expect(failureWords(quota).todo).toContain('starts again on')
    // Resuming adds no credit, so it is not what fixes it, and who can add some is named.
    for (const error of [bankEmpty, bankLow, bankLimit])
      expect(failureWords(error, 'OpenAI', '@ada')).toEqual({
        text: error,
        todo: '@ada was asked for more, and this goes on by itself once they add some.',
        fix: 'credit',
        detail: null,
      })
    // Nobody can resume what a closed bank paid for: something else has to pay.
    for (const error of [bankClosed, takenAway])
      expect(failureWords(error)).toMatchObject({ text: error, fix: 'payer' })
    // Money that others hold for a moment is no reason to ask for more.
    for (const error of [SPENDING_STOPS.bankBusy, SPENDING_STOPS.quotaBusy])
      expect(failureWords(error)).toMatchObject({ text: error, fix: 'resume', detail: null })
    expect(
      failureWords(
        'Nobody told Wica what test/new costs, so it cannot be held to a limit. Whoever it belongs to can give its price on the page of spending.',
      ),
    ).toMatchObject({ fix: 'price' })
  })
})
