// A demonstration of the shelf (ADR 0073), with invented French content: a Wica in memory, whose
// rooms have an empty shelf, one in use and one of thirty things. The demonstration model answers,
// and no provider is called.
//
//   bun run build && PORT=4212 bun scripts/shelf-demo.ts     # in apps/web
//
// On a passage commented with the button beside it, it understands "plus court", "supprime" and
// "remplace par…", changes that passage and no other, and answers a question without changing it.
// It understands a few sentences: "Écris l'invitation", "Montre-moi la liste des courses",
// "Raccourcis le deuxième paragraphe" and "Ajoute que…", on the text that is open.

import type { AssistantPart } from '@workers-intelligence-commons/harness'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import type { ThingView } from '@workers-intelligence-commons/wica-client/api'
import {
  placeWritten,
  type Stretch,
  stretchesOf,
} from '@workers-intelligence-commons/wica-client/passage'
import { type DemoScript, LIST_PAGE } from '../test/e2e/demo-model.ts'
import { startDemoWica } from '../test/e2e/wica.ts'

const INVITATION = `# Fête des voisins

Chères voisines, chers voisins,

Nous nous retrouvons le **samedi 13 juin à partir de 18 h** dans la cour. Comme l’an dernier, il y aura une grande table, et nous sortirons aussi les bancs du local à vélos, que Samira a repeints au printemps. S’il pleut, nous nous serrerons dans le hall, qui est assez grand pour nous tous.

Chacun apporte un plat et ce qu’il aime boire.

## Ce qu’il reste à faire

- [x] Demander la cour au syndic
- [ ] Réserver les tréteaux à la mairie
- [ ] Mettre une affiche dans l’ascenseur
- [ ] Prévenir le deuxième étage pour la musique

À bientôt,

Léa, 3ᵉ gauche`

const COURSES = LIST_PAGE.replace('<html>', '<html lang="fr"><title>Liste des courses</title>')
  .replace('Send what is ticked', 'Envoyer ce qui est coché')
  .replace("'Ticked: '", "'J’ai déjà : '")
  .replace("'Sent.'", "'Envoyé.'")
  .replace("'Refused: '", "'Refusé : '")

type Listed = { readonly id: string; readonly kind: string; readonly open?: boolean }

const wordsOf = (entry: object | undefined) =>
  entry !== undefined && 'parts' in entry
    ? (entry.parts as { type: string; text?: string }[]).map((p) => p.text ?? '').join('')
    : ''

/** Reads the text that is open, then does `change` on it: a call each time the model is asked. */
const onOpenText = (
  results: readonly string[],
  id: string,
  change: (paragraphs: readonly string[]) => { old: string; new: string } | null,
  said: string,
): AssistantPart[] => {
  const call = (tool: string, input: object): AssistantPart[] => [
    { type: 'tool_call', callId: `${id}-${results.length}`, tool, input },
  ]
  if (results.length === 0) return call('list_shelf', {})
  const { things } = JSON.parse(results[0]!) as { things: Listed[] }
  const texts = things.filter(({ kind }) => kind === 'text')
  const open = texts.find((thing) => thing.open) ?? texts[0]
  if (open === undefined)
    return [{ type: 'text', text: 'Il n’y a pas encore de texte sur l’étagère.' }]
  if (results.length === 1) return call('read_from_shelf', { thing: open.id })
  if (results.length === 2) {
    const { text } = JSON.parse(results[1]!) as { text: string }
    const edit = change(text.split(/\n\n+/u))
    if (edit === null) return [{ type: 'text', text: 'Je n’ai rien trouvé à changer.' }]
    return call('edit_on_shelf', { thing: open.id, ...edit })
  }
  return [{ type: 'text', text: said }]
}

/** What a comment asks to make of the words it is about; `null` when it asks for no change. */
const madeOf = (words: string, comment: string): string | null => {
  const instead =
    /^(?:remplace[rz]?|mets|écris)(?: ça| ceci)? (?:par )?[:«"“ ]*(.+?)[»"” ]*$/isu.exec(
      comment.trim(),
    )?.[1]
  if (instead !== undefined) return instead
  if (/supprim|enlève|retire/iu.test(comment)) return ''
  if (/court|raccourci/iu.test(comment)) {
    const first = /^.*?[.!?](?=\s|$)/su.exec(words)?.[0] ?? words
    if (first !== words) return first
    return `${words
      .split(/\s+/u)
      .slice(0, 5)
      .join(' ')
      .replace(/[,;:.]$/u, '')}.`
  }
  return null
}

/** Answers the passages a message comments on: one call for each change asked for, then a sentence. */
const onPassages = (
  stretches: readonly Stretch[],
  results: readonly string[],
  id: string,
): AssistantPart[] => {
  const changes = stretches.flatMap(({ about, text: comment }) => {
    const made = about === null ? null : madeOf(about.words, comment)
    return about === null || made === null ? [] : [{ about, made }]
  })
  const next = changes[results.length]
  if (next !== undefined)
    return [
      {
        type: 'tool_call',
        callId: `${id}-${results.length}`,
        tool: 'edit_on_shelf',
        input: {
          thing: next.about.thing,
          place: placeWritten(next.about),
          old: next.about.words,
          new: next.made,
        },
      },
    ]
  const [first] = stretches.filter(({ about }) => about !== null)
  const done = results.filter((result) => result.includes('"version"')).length
  return [
    {
      type: 'text',
      text:
        changes.length === 0
          ? `Vous me parlez du paragraphe ${first!.about!.paragraph} de « ${first!.about!.name} ». Je n’y ai rien changé. Dites-moi « plus court », « supprime » ou « remplace par… ».`
          : done < changes.length
            ? 'Ces mots ne sont plus dans le texte comme vous les aviez commentés. Je n’ai rien changé d’autre.'
            : done === 1
              ? 'C’est fait : j’ai changé ce passage, et rien d’autre.'
              : `C’est fait : j’ai changé ces ${done} passages, et rien d’autre.`,
    },
  ]
}

const script: DemoScript = (request) => {
  const from = request.view.findLastIndex((entry) => entry.kind === 'message')
  const message = request.view[from]
  const words = wordsOf(message)
  const id = `demo-${message !== undefined && 'id' in message ? String(message.id) : ''}`
  const results = request.view
    .slice(from)
    .flatMap((entry) =>
      entry.kind === 'tool_result'
        ? [entry.output.map((p) => (p.type === 'text' ? p.text : '')).join('')]
        : [],
    )
  const stretches = stretchesOf(words)
  if (stretches.some(({ about }) => about !== null)) return onPassages(stretches, results, id)
  if (/invitation/iu.test(words))
    return results.length > 0
      ? [
          {
            type: 'text',
            text: 'L’invitation est sur l’étagère. Ouvrez-la : vous pouvez la corriger vous-même, ou me dire quoi changer.',
          },
        ]
      : [
          {
            type: 'tool_call',
            callId: `${id}-0`,
            tool: 'write_on_shelf',
            input: { name: 'Invitation des voisins', text: INVITATION },
          },
        ]
  if (/courses/iu.test(words))
    return results.length > 0
      ? [
          {
            type: 'text',
            text: 'Voici la liste. Cochez ce que vous avez déjà, puis envoyez-la-moi.',
          },
        ]
      : [
          {
            type: 'tool_call',
            callId: `${id}-0`,
            tool: 'show_page',
            input: {
              html: COURSES,
              text: 'La liste des courses : pain, tomates, fromage, citronnade.',
              data: { items: ['pain', 'tomates', 'fromage', 'citronnade'] },
            },
          },
        ]
  if (/raccourci/iu.test(words))
    return onOpenText(
      results,
      id,
      (paragraphs) => {
        const plain = paragraphs.filter((p) => !/^(#|- |\d+\. |```)/u.test(p))
        const second = plain[1]
        if (second === undefined) return null
        const first = /^.*?[.!?](?=\s|$)/u.exec(second)?.[0] ?? second
        return first === second ? null : { old: second, new: first }
      },
      'C’est fait : le deuxième paragraphe ne garde que sa première phrase.',
    )
  const added = /^ajoute(?:z)? (?:que |qu’|qu')?(.+)$/iu.exec(words.trim())?.[1]
  if (added !== undefined)
    return onOpenText(
      results,
      id,
      (paragraphs) => {
        const last = paragraphs.findLast((p) => p.trim() !== '')
        const line = `${added[0]!.toLocaleUpperCase()}${added.slice(1).replace(/[.\s]*$/u, '')}.`
        return last === undefined ? null : { old: last, new: `${line}\n\n${last}` }
      },
      'Je l’ai ajouté avant la dernière ligne.',
    )
  if (/j’ai déjà/iu.test(words))
    return [
      { type: 'text', text: `C’est noté. ${words.replace(/^J’ai déjà : /u, 'Vous avez : ')}.` },
    ]
  return null
}

const wica = await startDemoWica('single-person', Number(process.env['PORT'] ?? 0), {
  delayMs: 25,
  script,
})
const opened = await fetch(wica.launch, { redirect: 'manual' })
const cookie = opened.headers
  .getSetCookie()
  .map((c) => c.split(';')[0])
  .join('; ')
const send = async <A>(method: string, path: string, body: BodyInit, type = 'application/json') => {
  const answer = await fetch(`${wica.url}${path}`, {
    method,
    headers: { cookie, origin: wica.url, 'content-type': type },
    body,
  })
  if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`)
  return (await answer.json().catch(() => ({}))) as A
}
const call = <A = ThingView>(method: string, path: string, body: object) =>
  send<A>(method, path, JSON.stringify(body))
const client = createWicaClient({
  url: wica.url,
  fetch: (request) => {
    request.headers.set('cookie', cookie)
    return fetch(request)
  },
})
const text = (room: string, name: string, words: string) =>
  call('POST', `/api/conversations/${room}/shelf`, { name, text: words })
const folder = (room: string, name: string, things: readonly ThingView[]) =>
  call('POST', `/api/conversations/${room}/shelf/folders`, {
    name,
    things: things.map((t) => t.id),
  })
const say = async (room: string, words: string) => {
  await call('POST', `/api/conversations/${room}/messages`, {
    parts: [{ type: 'text', text: words }],
  })
  // The answer is the last thing the journal holds once the Wicamarade is done.
  for (let round = 0; round < 200; round++) {
    await Bun.sleep(100)
    const read = await client.read(`conversation:${room}`, null)
    const entries = read.ok && read.value.kind === 'reload' ? read.value.entries : []
    const items = (
      entries.map((e) => e.value) as unknown as { seq: number; item: { kind: string } }[]
    )
      .toSorted((a, b) => a.seq - b.seq)
      .map(({ item }) => item.kind)
    if (items.at(-1) === 'text') return
  }
  throw new Error(`no answer to “${words}”`)
}

await call('POST', '/api/me/setup', {})
setInterval(() => void wica.tick(), 1000)
const agent = (name: string) => call<{ id: string }>('POST', '/api/agents', { name })

const neighbours = await agent('Voisinage')
await say(neighbours.id, 'Écris l’invitation pour la fête des voisins')
await say(neighbours.id, 'Montre-moi la liste des courses')
const plan = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#f2ead9"/><path d="M40 40H600V360H40Z" fill="none" stroke="#1c1917" stroke-width="6"/><path d="M200 170H440V230H200Z" fill="#e2a127"/><circle cx="110" cy="110" r="42" fill="#c62f26"/><text x="250" y="208" font-size="26" font-family="serif">Grande table</text><text x="60" y="190" font-size="22" font-family="serif">Tilleul</text></svg>`
const picture = await send<{ id: string }>(
  'POST',
  `/api/conversations/${neighbours.id}/files?name=${encodeURIComponent('Plan de la cour.svg')}`,
  plan,
  'image/svg+xml',
)
await call('POST', `/api/conversations/${neighbours.id}/shelf/files`, { file: picture.id })
await folder(neighbours.id, 'L’an dernier', [
  await text(
    neighbours.id,
    'Ce qui a marché',
    'La musique douce jusqu’à 22 h, et les bancs contre le mur du fond.\n\nIl manquait de l’eau fraîche.',
  ),
  await text(neighbours.id, 'Qui était là', '- Léa\n- Samira\n- Joël et Inès\n- Mme Perrot'),
])

const garden = await agent('Jardin partagé')
const seeds = ['Tomates', 'Haricots', 'Courges', 'Basilic', 'Radis', 'Laitues', 'Blettes', 'Fèves']
const sheets: ThingView[] = []
for (const seed of seeds)
  sheets.push(
    await text(
      garden.id,
      `Semis : ${seed.toLocaleLowerCase()}`,
      `${seed} : semer au chaud, puis repiquer quand il ne gèle plus.\n\nArroser le matin.`,
    ),
  )
await folder(garden.id, 'Semis', sheets)
for (let week = 1; week <= 14; week++)
  await text(
    garden.id,
    `Compte rendu, semaine ${week}`,
    `Présents : ${3 + (week % 5)} personnes. ${week % 2 === 0 ? 'Nous avons retourné le compost.' : 'Nous avons désherbé l’allée.'}`,
  )
for (const name of [
  'Règles du jardin',
  'Tour d’arrosage de l’été',
  'Lettre à la mairie',
  'Outils à réparer',
  'Numéros utiles',
  'Idées pour la mare',
  'Recette de purin d’ortie',
])
  await text(garden.id, name, `${name}.\n\nÀ compléter ensemble à la prochaine réunion.`)

const reading = await agent('Lecture')
const party = await call<{ id: string }>('POST', '/api/channels', {
  name: 'Préparer la fête',
  agents: [neighbours.id, reading.id],
})
await text(
  party.id,
  'Qui apporte quoi',
  '# Qui apporte quoi\n\n- [x] Samira : la citronnade\n- [ ] Joël : les chaises pliantes\n- [ ] Inès : la musique\n\nLe reste se décide ici, tous ensemble.',
)
console.log(`READY ${wica.launch}`)
