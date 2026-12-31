// A Wica in memory with several invented people, what they share and what they said, for the browser
// checks and for the demonstration `scripts/ensemble-demo.ts`. The demonstration model answers with
// words written here: no provider is called and nothing leaves the computer.
//
// In a room, « note » makes a Wicamarade ask for an approval. In a channel, « demande à <name> »
// makes it call another one with an `@`.

import type { AssistantPart } from '@workers-intelligence-commons/harness'
import { openSession } from '../../../../packages/core/src/auth/authenticator.ts'
import type { DemoScript } from './demo-model.ts'
import { newcomerStep } from './newcomer-model.ts'
import { startDemoWica } from './wica.ts'

/** What each Wicamarade says, by its name, then by the words of who wrote to it. */
const SAID: Readonly<Record<string, readonly (readonly [RegExp, string])[]>> = {
  Voyages: [
    [
      /sans avion/iu,
      'C’est possible en deux jours de train : Paris, Hendaye, puis Lisbonne par Vigo ou par Madrid.\n\nLe plus agréable coupe le voyage à Saint-Sébastien, avec une nuit sur place. Il faut réserver la partie espagnole six semaines avant.',
    ],
    [
      /pour trois/iu,
      'Pour trois, compte environ **640 €** de train aller et retour, et **95 € la nuit** pour un appartement à l’Alfama.\n\nJe peux surveiller les prix et te prévenir quand ils baissent.',
    ],
    [
      /en train/iu,
      'Deux jours de train, avec une nuit à Saint-Sébastien : environ **215 € par personne**, aller et retour.\n\nIl me manque les dates.',
    ],
    [
      /jeudi 14/iu,
      'Alors je retiens du 14 au 18 mai. Départ le jeudi à 7 h 52, retour le lundi soir. Je ne paie rien sans votre accord.',
    ],
  ],
  Semainier: [
    [
      /jeudi où/iu,
      'Sam a deux jeudis libres en mai : le **14** et le **28**.\n\nLe 14 est suivi d’un vendredi libre aussi.',
    ],
    [
      /quels jours/iu,
      '@Voyages, Sam peut partir du **jeudi 14** au **lundi 18 mai**. Je ne dis pas ce que Sam fait les autres jours.',
    ],
  ],
  Billets: [[/./u, 'Ce matin, l’aller est à **104 €** et le retour à **111 €**.']],
  Potager: [
    [
      /tomates/iu,
      'Les tomates peuvent sortir après le 15 mai. Avant, une nuit froide suffit à les perdre.',
    ],
  ],
  Fanfare: [
    [/morceaux/iu, 'J’en ai deux. Je cherche le troisième, une valse lente à l’accordéon.'],
  ],
  Voisinage: [
    [
      /qui apporte quoi/iu,
      'Pour l’instant : Inès apporte la sono, Joël les tréteaux, et Samira la citronnade. Il manque le pain et quelqu’un pour les affiches.',
    ],
  ],
  'Carnet de maison': [
    [
      /menuisier/iu,
      'C’est noté : le menuisier passe mardi à 9 h, et il faut dégager le couloir la veille.',
    ],
  ],
}

const wordsOf = (entry: object | undefined) =>
  entry !== undefined && 'parts' in entry
    ? (entry.parts as readonly { readonly text?: string }[]).map((p) => p.text ?? '').join('')
    : ''

type Call = <A = { id: string }>(method: string, path: string, body?: object) => Promise<A>
export type SomeoneThere = {
  readonly id: string
  readonly name: string
  readonly username: string
  readonly email: string
  readonly call: Call
}

const PEOPLE = {
  ada: 'Ada Lemaire',
  sam: 'Sam Rivière',
  mina: 'Mina Haddad',
  leo: 'Léo Marchand',
  ines: 'Inès Morel',
  joel: 'Joël Petit',
  samira: 'Samira Kaci',
  nour: 'Nour Benali',
} as const
export type Someone = keyof typeof PEOPLE
export const PASSWORD = 'des bateaux de papier'

export type Several = Awaited<ReturnType<typeof startSeveral>>

export async function startSeveral(
  options: {
    readonly port?: number
    readonly delayMs?: number
    /** Whether nobody shares anything yet: the people are there, and that is all. */
    readonly bare?: boolean
    readonly before?: (request: Request) => Promise<Response | null>
    /** What the server is made with besides, such as invented providers. */
    readonly wica?: Pick<
      NonNullable<Parameters<typeof startDemoWica>[2]>,
      'modelFetch' | 'mute' | 'set' | 'now'
    >
  } = {},
) {
  let calls = 0
  /** How many times a model was asked to answer. */
  let asked = 0
  /** Until when the answers already given are still being written. */
  let writes = 0
  const delayMs = options.delayMs ?? 18
  const named = new Map<string, string>()
  const speak = (words: string) => {
    writes = Math.max(writes, Date.now()) + words.split(' ').length * delayMs * 1.5 + 200
    return [{ type: 'text', text: words } satisfies AssistantPart]
  }
  const script: DemoScript = (request) => {
    if (newcomerStep(request) !== null) return null
    asked += 1
    const last = request.view.at(-1)
    if (last?.kind === 'tool_result' || last?.kind === 'tool_outcome')
      return speak(
        /not allow|refus|did not/iu.test(JSON.stringify(last))
          ? 'D’accord, je n’ai rien écrit.'
          : 'C’est noté.',
      )
    const words = wordsOf(
      request.view.findLast(({ kind }) => kind === 'message' || kind === 'agent_message'),
    )
    // Who asked is above their words, which come last.
    const said = words.split('\n').findLast((line) => line.trim() !== '') ?? ''
    if (/\bnote\b/iu.test(said))
      return [
        {
          type: 'tool_call',
          callId: `several-${++calls}`,
          tool: 'write_note',
          input: { text: said.replace(/^@\S+[ ,]*/u, '') },
        },
      ]
    const to = /demande à (\p{L}+)/iu.exec(said)?.[1]
    if (to !== undefined) return speak(`@${to}, quels jours sont libres en mai ?`)
    const who = named.get(request.conversationId.split(':').at(-1) ?? '') ?? ''
    const known = SAID[who]?.find(([about]) => about.test(said))?.[1]
    return speak(
      known ??
        'J’ai bien lu ton message. Cette réponse est écrite d’avance : aucun modèle n’est appelé ici.',
    )
  }
  const wica = await startDemoWica('accounts', options.port ?? 0, {
    ...options.wica,
    delayMs,
    script,
    ...(options.before ? { before: options.before } : {}),
  })

  /** A session of someone, as the header a browser would then send. */
  async function session(personId: string, url = wica.url) {
    const opened = await openSession(wica.auth, new Request(url), personId, new Date())
    if (!opened.ok) throw new Error('the session did not open')
    return opened.value
  }

  async function arrives(username: string, name: string): Promise<SomeoneThere> {
    const cookies = new Map<string, string>()
    const call: Call = async (method, path, body) => {
      const answer = await fetch(`${wica.url}${path}`, {
        method,
        headers: {
          cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; '),
          origin: wica.url,
          'content-type': 'application/json',
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
      for (const cookie of answer.headers.getSetCookie()) {
        const [key = '', ...value] = cookie.split(';')[0]?.split('=') ?? []
        cookies.set(key, value.join('='))
      }
      if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`)
      return (await answer.json().catch(() => ({}))) as never
    }
    const email = `${username}@example.org`
    await wica.auth.signUp.invite({ email, invitedBy: null, invitedAt: new Date() })
    await call('POST', '/auth/wica/password/create', { name, email, password: PASSWORD })
    await call('POST', '/api/me/setup', {})
    const { id } = await call('GET', '/api/me')
    await call('PUT', '/api/me/username', { username })
    return { id, name, username, email, call }
  }

  const people = {} as Record<Someone, SomeoneThere>
  for (const [username, name] of Object.entries(PEOPLE))
    people[username as Someone] = await arrives(username, name)
  await wica.orgs.setInstanceAdmin(people.ada.id, true)

  const agent = async (owner: Someone, name: string) => {
    const { id } = await people[owner].call('POST', '/api/agents', { name })
    named.set(id, name)
    return id
  }
  /** Waits until nobody has answered for a moment. */
  const settle = async () => {
    await Bun.sleep(400)
    while (Date.now() < writes + 300) await Bun.sleep(50)
  }
  /** Writes, and waits for whoever it wakes to have answered. */
  const say = async (who: Someone, room: string, text: string) => {
    await people[who].call('POST', `/api/conversations/${room}/messages`, {
      parts: [{ type: 'text', text }],
    })
    await settle()
  }
  const share = (
    who: Someone,
    kind: 'agent' | 'channel',
    id: string,
    to: Someone,
    level: 'see' | 'use' | 'manage',
  ) =>
    people[who].call('PUT', `/api/access/${kind}/${id}`, {
      with: { kind: 'person', id: people[to].id },
      level,
    })
  const befriend = async (one: Someone, other: Someone) => {
    await people[one].call('PUT', `/api/contacts/${other}`, {})
    await people[other].call('POST', `/api/contacts/${one}/accept`, {})
  }
  const link = (who: Someone, kind: 'agent' | 'channel', id: string, level: 'see' | 'use') =>
    people[who].call<{ id: string; token: string }>('POST', `/api/access/${kind}/${id}/links`, {
      level,
    })
  const base = {
    ...wica,
    people,
    session,
    agent,
    say,
    share,
    befriend,
    link,
    settle,
    /** Someone else who arrives, such as one of many. */
    async another(username: string, name: string) {
      const arrived = await arrives(username, name)
      ;(people as Record<string, SomeoneThere>)[username] = arrived
      return arrived
    },
    asked: () => asked,
  }
  if (options.bare === true) return { ...base, rooms: null, open: null }

  for (const other of ['sam', 'mina', 'leo', 'ines', 'joel', 'samira'] as const)
    await befriend(other, 'ada')
  await befriend('mina', 'sam')
  await befriend('leo', 'ines')

  const rooms = {
    voyages: await agent('ada', 'Voyages'),
    voisinage: await agent('ada', 'Voisinage'),
    maison: await agent('ada', 'Carnet de maison'),
    semainier: await agent('sam', 'Semainier'),
    potager: await agent('sam', 'Potager'),
    repetitions: await agent('mina', 'Répétitions'),
    billets: await agent('mina', 'Billets'),
    fanfare: await agent('leo', 'Fanfare'),
  }
  await say(
    'ada',
    rooms.voyages,
    'On voudrait aller à Lisbonne en mai, sans avion. C’est faisable ?',
  )
  await say('ada', rooms.voyages, 'Et combien ça coûterait pour trois ?')
  await say('sam', rooms.semainier, 'Trouve un jeudi où Ada et moi sommes libres en mai.')
  await say('sam', rooms.potager, 'Quand est-ce qu’on sort les tomates ?')
  await say('ada', rooms.voisinage, 'Qui apporte quoi pour la fête ?')
  await say('ada', rooms.maison, 'Le menuisier passe mardi à 9 h.')

  await share('ada', 'agent', rooms.voyages, 'sam', 'use')
  await share('ada', 'agent', rooms.voyages, 'mina', 'see')
  await share('sam', 'agent', rooms.semainier, 'ada', 'use')
  await share('sam', 'agent', rooms.semainier, 'mina', 'use')
  await share('mina', 'agent', rooms.repetitions, 'ada', 'manage')
  for (const other of ['leo', 'ines', 'joel', 'samira'] as const)
    await share('ada', 'agent', rooms.repetitions, other, 'use')
  await share('ada', 'agent', rooms.voisinage, 'ines', 'use')

  const { id: lisbonne } = await people.ada.call('POST', '/api/channels', {
    name: 'Lisbonne en mai',
    agents: [rooms.voyages, rooms.semainier],
  })
  await share('ada', 'channel', lisbonne, 'sam', 'use')
  await share('ada', 'channel', lisbonne, 'mina', 'manage')
  // Whose channel it is may talk to whoever is brought into it (ADR 0082).
  await share('mina', 'agent', rooms.billets, 'ada', 'use')
  await people.mina.call('PATCH', `/api/channels/${lisbonne}`, { add: [rooms.billets] })
  await say(
    'sam',
    lisbonne,
    'Je suis partant pour cinq jours, mais pas la première semaine de mai.',
  )
  await say('mina', lisbonne, 'Pareil pour moi. Et j’ai promis de ne pas prendre l’avion.')
  await say('ada', lisbonne, '@Voyages, tu nous proposes quelque chose en train ?')
  await say('mina', lisbonne, '> Il me manque les dates.\n\n@Voyages, demande à Semainier.')

  const { id: fete } = await people.ada.call('POST', '/api/channels', {
    name: 'Fête des voisins',
    agents: [rooms.voisinage],
  })
  await share('ada', 'channel', fete, 'leo', 'manage')
  for (const other of ['ines', 'joel', 'samira'] as const)
    await share('ada', 'channel', fete, other, 'use')
  await share('leo', 'agent', rooms.fanfare, 'ada', 'use')
  await people.leo.call('PATCH', `/api/channels/${fete}`, { add: [rooms.fanfare] })
  await say('ines', fete, 'J’ai la sono, et une rallonge de 20 mètres.')
  await say('joel', fete, 'Et moi les tréteaux, si quelqu’un m’aide à les descendre.')
  await say(
    'samira',
    fete,
    '> si quelqu’un m’aide à les descendre\n\n@joel, je suis là samedi matin.',
  )
  await say('leo', fete, '@Fanfare, il nous faut trois morceaux calmes pour après 22 h.')

  // What waits: a request to be a contact, something just shared, and an approval born in a channel.
  await people.nour.call('PUT', '/api/contacts/ada', {})
  await share('sam', 'agent', rooms.potager, 'ada', 'see')
  await people.ada.call('POST', `/api/conversations/${lisbonne}/messages`, {
    parts: [{ type: 'text', text: '@Semainier, note que nous partons le 14 mai.' }],
  })
  const open = await link('ada', 'agent', rooms.voyages, 'use')
  return { ...base, rooms: { ...rooms, lisbonne, fete }, open }
}
