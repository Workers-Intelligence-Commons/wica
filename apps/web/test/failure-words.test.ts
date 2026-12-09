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
    ).toBe('The provider refused the key. Check it in Settings, under Models.')
    expect(said('Incorrect API key provided: sk-wrong***1234.')).toContain('refused the key')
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
    expect(said('the model adapter crashed')).toBe(
      'Something went wrong inside Wica. Resume to try again.',
    )
  })

  test('keeps what the provider wrote for whoever asks', () => {
    const raw = '529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'
    expect(failureWords(raw).detail).toBe(raw)
    expect(failureWords('Something unheard of').text).toBe(
      'The model could not answer. Resume to try again.',
    )
  })
})
