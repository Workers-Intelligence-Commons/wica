// A demonstration of the everyday subjects, with invented French content: the search that opens a
// message, the size of the text, one's own buttons, a photo or a file with a message, the sheet of a
// long errand and the voice (ADR 0099 to 0103). A Wica in memory, whose model and voice are
// invented: no provider is called, and nothing leaves the computer.
//
//   bun run build && PORT=4236 bun scripts/everyday-demo.ts     # in apps/web
//
// The voice writes down the same sentence whatever is said, and reads aloud with a soft note.

import type { DemoScript } from '../test/e2e/demo-model.ts'
import { startDemoWica } from '../test/e2e/wica.ts'

const DICTATED = 'Peux-tu vérifier les horaires du camion pour samedi ?'

/** Two seconds of a soft note, as a sound file. */
function note(): string {
  const rate = 8000
  const samples = rate * 2
  const view = new DataView(new ArrayBuffer(44 + samples * 2))
  const word = (at: number, text: string) => {
    for (const [i, letter] of [...text].entries()) view.setUint8(at + i, letter.charCodeAt(0))
  }
  word(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  word(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  word(36, 'data')
  view.setUint32(40, samples * 2, true)
  for (let i = 0; i < samples; i++) {
    const fades = Math.sin((Math.PI * i) / samples)
    view.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 330 * i) / rate) * fades * 5000, true)
  }
  return btoa(String.fromCharCode(...new Uint8Array(view.buffer)))
}

/** The provider of the voice, invented: any other request gets an empty answer. */
const invented = (async (input: string | URL | Request, init?: RequestInit) => {
  const { url } = new Request(input, init)
  if (url.includes('/audio/voices')) return Response.json({ data: [{ id: 'invented' }] })
  if (url.endsWith('/audio/transcriptions')) return Response.json({ text: DICTATED })
  if (url.endsWith('/audio/speech')) return Response.json({ audio_data: note() })
  // Its key also has it write the answers: the same words written in advance, one at a time.
  if (url.endsWith('/responses')) return written(await new Request(input, init).json())
  // The key is checked by asking for the list of models, which is empty here.
  return Response.json({ data: [] })
}) as typeof fetch

const ANSWERS: readonly (readonly [RegExp, string])[] = [
  [
    /camion/iu,
    'Le camion est réservé samedi à 9 h, chez Transports Belon. Le code du portail est 4B27, et il faut rendre les clés avant 18 h.',
  ],
  [/cartons/iu, 'Il te faut une trentaine de cartons, dont six petits pour les livres.'],
  [
    /électricité/iu,
    'Le contrat s’arrête le jour de l’état des lieux. Relève le compteur ce jour-là.',
  ],
  [/quoi de neuf/iu, 'Rien de nouveau depuis hier : il reste l’assurance à signer.'],
]
const answerTo = (asked: string) => ANSWERS.find(([about]) => about.test(asked))?.[1]

function written(body: { readonly input?: readonly object[]; readonly model?: string }) {
  const text = answerTo(JSON.stringify(body.input?.at(-1) ?? '')) ?? 'C’est noté. Je m’en occupe.'
  const item = { id: 'said', type: 'message', role: 'assistant' }
  const done = {
    ...item,
    status: 'completed',
    content: [{ type: 'output_text', text, annotations: [] }],
  }
  const event = (type: string, value: object) =>
    `event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`
  const place = { item_id: 'said', output_index: 0, content_index: 0 }
  const lines = [
    event('response.created', { response: { id: 'invented', status: 'in_progress', output: [] } }),
    event('response.output_item.added', {
      output_index: 0,
      item: { ...item, status: 'in_progress', content: [] },
    }),
    ...text
      .split(/(?<= )/u)
      .map((delta) => event('response.output_text.delta', { ...place, delta })),
    event('response.output_text.done', { ...place, text }),
    event('response.output_item.done', { output_index: 0, item: done }),
    event('response.completed', {
      response: {
        id: 'invented',
        object: 'response',
        model: body.model,
        status: 'completed',
        output: [done],
        usage: { input_tokens: 900, output_tokens: 40, total_tokens: 940 },
      },
    }),
  ]
  const stream = new ReadableStream<string>({
    async pull(controller) {
      const line = lines.shift()
      if (line === undefined) return controller.close()
      await Bun.sleep(25)
      controller.enqueue(line)
    },
  })
  return new Response(stream.pipeThrough(new TextEncoderStream()), {
    headers: { 'content-type': 'text/event-stream' },
  })
}

const script: DemoScript = (request) => {
  const message = request.view.findLast((entry) => entry.kind === 'message')
  const words = JSON.stringify(message ?? '')
  const answer = answerTo(words)
  return answer === undefined ? null : [{ type: 'text', text: answer }]
}

const wica = await startDemoWica('single-person', Number(process.env['PORT'] ?? 0), {
  delayMs: 25,
  script,
  modelFetch: invented,
})
const opened = await fetch(wica.launch, { redirect: 'manual' })
const cookie = opened.headers
  .getSetCookie()
  .map((c) => c.split(';')[0])
  .join('; ')
const send = async <A>(
  method: string,
  path: string,
  body?: BodyInit,
  type = 'application/json',
) => {
  const answer = await fetch(`${wica.url}/api${path}`, {
    method,
    headers: { cookie, origin: wica.url, 'content-type': type },
    ...(body === undefined ? {} : { body }),
  })
  const text = await answer.text()
  if (!answer.ok) throw new Error(`${path}: ${answer.status} ${text}`)
  return (text === '' ? {} : JSON.parse(text)) as A
}
const call = <A = { readonly id: string }>(method: string, path: string, body: object) =>
  send<A>(method, path, JSON.stringify(body))
/** Writes in a room, and waits for its answer. */
async function say(room: string, parts: readonly object[]) {
  const texts = async () =>
    (
      await send<{ items: { kind: string }[] }>('GET', `/conversations/${room}/messages`)
    ).items.filter(({ kind }) => kind === 'answer').length
  const before = await texts()
  await call('POST', `/conversations/${room}/messages`, { parts })
  for (let round = 0; round < 200 && (await texts()) === before; round++) await Bun.sleep(100)
}
const words = (text: string) => ({ type: 'text', text })

await call('POST', '/me/setup', {})
setInterval(() => void wica.tick(), 1000)
await call('PUT', '/models/access/person/mistral/key', { key: 'sk-invented' })
const agent = (name: string) => call('POST', '/agents', { name })

const move = await agent('Déménagement')
await say(move.id, [words('Tu as réservé le camion ?')])
for (const text of [
  'Combien de cartons faut-il ?',
  'Et l’électricité, on l’arrête quand ?',
  'Quoi de neuf pour le déménagement ?',
])
  await say(move.id, [words(text)])
const plan = `Salon : les livres et le canapé.\nCuisine : la vaisselle, à emballer en dernier.\nChambre : le lit se démonte avec la clé de 6.\n`
const { id: file } = await send<{ id: string }>(
  'POST',
  `/conversations/${move.id}/files?name=${encodeURIComponent('Pièce par pièce.txt')}`,
  plan,
  'text/plain',
)
await say(move.id, [
  { type: 'file', uri: `wica-file:${file}`, mediaType: 'text/plain', sha256: '' },
  words('Voici ce qu’il y a dans chaque pièce, pour les cartons.'),
])
await call('POST', `/conversations/${move.id}/buttons`, {
  text: 'Quoi de neuf pour le déménagement ?',
  name: 'Quoi de neuf ?',
})
await call('POST', `/conversations/${move.id}/sheet/steps`, {
  title: 'Le déménagement',
  steps: [
    { name: 'Réserver le camion', state: 'done' },
    {
      name: 'Signer l’assurance du nouveau logement',
      state: 'waits_for_person',
      description: 'Le contrat est prêt. Il ne manque que ta signature, avant vendredi.',
    },
    { name: 'Commander trente cartons', description: 'Dont six petits pour les livres.' },
    { name: 'Arrêter l’électricité' },
  ],
})
const garden = await agent('Jardin')
await say(garden.id, [words('Quand faut-il arroser les haricots ?')])
console.log(`READY ${wica.launch}`)
