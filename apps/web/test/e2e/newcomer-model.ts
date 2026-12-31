// What the demonstration model says as the crab with no name, and as the Wicamarade it becomes (ADR
// 0074): a whole conversation written in advance, in French, up to the birth. It knows
// only a few turns of phrase:
//
// - at their first message it asks one question with buttons, then it says who it would be;
// - refused with the button, it asks what does not suit, then proposes again under another name;
// - told in words, it does as a real model would: it answers a question and shows its sheet again,
//   shows it again when asked, takes the name that follows "plutôt", and says that the person agreed
//   only for a sentence that agrees and does nothing else.

import type { AssistantPart, ModelRequest } from '@workers-intelligence-commons/harness'

/** The names it proposes, one after the other. */
export const PROPOSED = ['Paperasse', 'Classeur', 'Trombone', 'Agrafe'] as const

const CONTEXT =
  'Tu t’occupes des papiers de la maison : le courrier, les factures et leurs dates. La personne reçoit tout sur papier et le photographie. Elle parle français.'

/** The folder it proposes to go in, when the person has one of that name. */
const FOLDER = 'Maison'

export const QUESTION = 'Quels papiers vous pèsent le plus ?'

/** What it answers any question about itself with. */
export const ANSWER =
  'Rien n’est créé tant que vous ne m’avez pas acceptée, et ce que j’utilise compte pour qui je travaille, comme la fiche le dit.'

/** What it says as it shows its sheet again. */
export const AGAIN = 'Voici ma fiche. Vous pouvez y changer mon nom.'

const say = (text: string): AssistantPart => ({ type: 'text', text })

const wordsOf = (item: ModelRequest['view'][number] | undefined) =>
  item !== undefined && 'parts' in item && Array.isArray(item.parts)
    ? item.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')
    : ''

/** The next answer of the crab with no name, `null` when the request is another's. */
export function newcomerStep(request: ModelRequest): AssistantPart[] | null {
  const { view } = request
  // Born with that context, it kept it as its instructions a moment ago, and greets the person.
  if (
    request.instructions.includes('This is your birth:') &&
    view.at(-1)?.kind === 'tool_result' &&
    view.some((item) => wordsOf(item).includes(CONTEXT))
  )
    return [
      say(
        'Me voici ! J’ai noté ce que vous m’avez dit : je m’occupe du courrier, des factures et de leurs dates. Envoyez-moi la photo d’un premier papier quand vous voulez.',
      ),
    ]
  if (!request.instructions.includes('You are a Wicamarade that does not exist yet')) return null
  const uses = view.flatMap((item) => (item.kind === 'tool_call' ? [item] : []))
  const did = (tool: string) => uses.filter((item) => item.tool === tool)
  const use = (tool: string, input: unknown): AssistantPart => ({
    type: 'tool_call',
    callId: `white-crab-${uses.length}`,
    tool,
    input,
  })
  const last = view.at(-1)
  const lastUse = uses.at(-1)?.tool
  const proposals = did('create_agent').length

  if (did('ask_user').length === 0 && proposals === 0)
    return [
      say('Avec plaisir.'),
      use('ask_user', {
        kind: 'choice',
        question: QUESTION,
        options: [
          { label: 'Le courrier et les factures' },
          { label: 'Les impôts' },
          { label: 'Un peu tout' },
        ],
      }),
    ]
  if (did('list_agents').length === 0) return [use('list_agents', {})]
  // The button that refuses answers the proposal: it asks what to change.
  if (
    lastUse === 'create_agent' &&
    last?.kind !== 'message' &&
    JSON.stringify(last).includes('something else')
  )
    return [
      say('Bien sûr.'),
      use('ask_user', {
        kind: 'choice',
        question: 'Qu’est-ce qui ne vous convient pas ?',
        options: [{ label: 'Le nom' }, { label: 'Ce dont je m’occuperais' }],
      }),
    ]
  const before = did('create_agent').at(-1)
  const words = last?.kind === 'message' ? wordsOf(last) : ''
  const asked = /plutôt\s+(\p{Lu}[\p{L}-]+)/u.exec(words)?.[1]
  if (before !== undefined && words !== '' && asked === undefined) {
    // What the person had changed on the sheet stays in every call.
    const answered = JSON.stringify(
      view.findLast((item) => item.kind === 'tool_result' && item.callId === before.callId) ?? '',
    ).replaceAll('\\"', '"')
    const changed = /changed on the sheet: (\{.*?\})\. Put that/u.exec(answered)?.[1]
    const { agreed: _, ...proposed } = before.input as Readonly<Record<string, unknown>>
    const same = { ...proposed, ...(changed === undefined ? {} : (JSON.parse(changed) as object)) }
    if (
      /^\s*(?:oui|d’accord|d'accord|parfait)(?:[\s,.!]+(?:vas-y|merci|c’est bien))*[\s.!]*$/iu.test(
        words,
      )
    )
      return [use('create_agent', { ...same, agreed: true })]
    if (words.includes('?')) return [say(ANSWER), use('create_agent', same)]
    if (/autre nom/iu.test(words) === false) return [say(AGAIN), use('create_agent', same)]
  }
  // It goes with the others of the house, when the person keeps some there.
  const folder = view.some(
    (item) => item.kind === 'tool_result' && JSON.stringify(item).includes(FOLDER),
  )
    ? { folder: FOLDER }
    : {}
  const name = asked ?? PROPOSED[proposals % PROPOSED.length]!
  return [
    say(
      proposals === 0
        ? `Je m’appellerais **${name}**. Je suivrais votre courrier et vos factures, et je vous préviendrais avant chaque date. Est-ce que cela vous va ?`
        : `Je m’appellerais plutôt **${name}**, et je ferais la même chose. Est-ce mieux ?`,
    ),
    use('create_agent', { name, context: CONTEXT, ...folder }),
  ]
}
