import { mistralVoice } from '../../src/voice/adapters/mistral.ts'
import { voiceConformance } from '../../src/voice/conformance.ts'

voiceConformance('Mistral', {
  provider: (answer) => mistralVoice({ fetch: answer }),
  written: (text) => Response.json({ text, usage: { prompt_audio_seconds: 1 } }),
  said: (sound) => Response.json({ audio_data: btoa(sound) }),
  besides: ({ url }) =>
    url.includes('/audio/voices') ? Response.json({ data: [{ id: 'anne' }] }) : null,
  textIn: async (request) => ((await request.json()) as { input: string }).input,
  recordingIn: async (request) => (await request.formData()).get('file') as Blob,
})
