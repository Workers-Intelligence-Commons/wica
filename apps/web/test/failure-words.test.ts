// What a person reads when a model call failed: one plain sentence, with the provider's own words
// kept for whoever asks for them.

import { describe, expect, test } from 'bun:test'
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
