// The voice of Mistral: Voxtral, which writes down and says. What it takes, answers and costs is as
// its documentation said on 2026-12-29 (https://docs.mistral.ai/api/endpoint/audio/transcriptions,
// /speech and /voices, and https://docs.mistral.ai/inference/pricing).

import { fail, ok, type Result } from '../../result.ts'
import type { VoiceFailure, VoiceProvider } from '../port.ts'

const BASE = 'https://api.mistral.ai'

const refused = ({ status }: Response): VoiceFailure => ({
  _tag: 'Refused',
  why: status === 401 || status === 403 ? 'key' : status === 429 ? 'busy' : 'other',
  status,
})

export function mistralVoice(options: { readonly fetch: typeof fetch }): VoiceProvider {
  const send = options.fetch

  /** What `read` finds in the answer to a request; a lost one may have been paid for. */
  async function asked<A>(
    path: string,
    key: string,
    init: RequestInit,
    read: (answer: unknown) => A | null,
  ): Promise<Result<A, VoiceFailure>> {
    try {
      const answer = await send(`${BASE}${path}`, {
        ...init,
        redirect: 'manual',
        headers: { ...init.headers, authorization: `Bearer ${key}` },
      })
      if (!answer.ok) {
        await answer.body?.cancel()
        return fail(refused(answer))
      }
      const found = read(await answer.json())
      return found === null ? fail({ _tag: 'Lost', cause: 'unreadable answer' }) : ok(found)
    } catch (cause) {
      return fail({ _tag: 'Lost', cause })
    }
  }

  /** A voice of Mistral's own that speaks `language`, else the first one it lists. */
  const voiceFor = (key: string, language: string, signal: AbortSignal) => {
    const first = (query: string) =>
      asked(`/v2/audio/voices?type=preset&page_size=1${query}`, key, { signal }, (answer) => {
        const { data } = answer as { data?: readonly { id?: unknown }[] }
        return Array.isArray(data) ? { id: data[0]?.id } : null
      })
    return first(`&language=${encodeURIComponent(language)}`).then((found) =>
      found.ok && typeof found.value.id !== 'string' ? first('') : found,
    )
  }

  return {
    id: 'mistral',
    dictation: {
      model: 'voxtral-mini-transcribe-3-1',
      perMinute: 0.0035,
      write(key, recording, signal) {
        const body = new FormData()
        body.set('model', 'voxtral-mini-transcribe-3-1')
        body.set('file', new Blob([recording], { type: 'audio/wav' }), 'recording.wav')
        return asked(
          '/v1/audio/transcriptions',
          key,
          { method: 'POST', body, signal },
          (answer) => {
            const { text } = answer as { text?: unknown }
            return typeof text === 'string' ? text.trim() : null
          },
        )
      },
    },
    reading: {
      model: 'voxtral-mini-tts-3-1',
      perMillion: 13,
      // It asks for texts under 300 words.
      longest: 1500,
      async say(key, text, language, signal) {
        const voice = await voiceFor(key, language, signal)
        // Looking for a voice costs nothing, so nothing was paid when it is what failed.
        if (!voice.ok)
          return voice.failure._tag === 'Refused'
            ? voice
            : fail({ _tag: 'Refused', why: 'other', status: 0 })
        const { id } = voice.value
        if (typeof id !== 'string') return fail({ _tag: 'Refused', why: 'other', status: 404 })
        return asked(
          '/v1/audio/speech',
          key,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              model: 'voxtral-mini-tts-3-1',
              input: text,
              voice_id: id,
              response_format: 'mp3',
            }),
            signal,
          },
          (answer) => {
            const { audio_data: sound } = answer as { audio_data?: unknown }
            return typeof sound === 'string' && sound !== ''
              ? Uint8Array.from(atob(sound), (it) => it.charCodeAt(0))
              : null
          },
        )
      },
    },
  }
}
