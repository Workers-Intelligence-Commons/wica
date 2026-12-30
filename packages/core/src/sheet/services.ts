// The sheet of a long errand as services (ADR 0102): what the person does on the paper on a room's
// wall and what the room's Wicamarades do there, on the same steps.

import type { SheetStep, SheetView, StepState } from '@workers-intelligence-commons/wica-client/api'
import type { AgentFailure, Conversation } from '../agents/port.ts'
import type { Action } from '../authz/port.ts'
import type { Result } from '../result.ts'
import {
  idOf,
  type Input,
  isRecord,
  list,
  object,
  oneOf,
  Refusal,
  type Room,
  type Service,
  type ServiceCall,
  text,
} from '../services/port.ts'
import {
  DESCRIPTION_MAX,
  NAME_MAX,
  STEPS_MAX,
  THINGS_MAX,
  TITLE_MAX,
  type StepWords,
  withoutStep,
  withStep,
  withSteps,
} from './sheet.ts'
import { type Sheet, sheetSeen, sheetView } from './port.ts'

export type SheetServicesOptions = {
  /** What a person is called. */
  readonly nameOf: (personId: string) => Promise<string | null>
  readonly room: Room<Conversation>
  /** Writes the sheet of a room if it is still at `revision`. */
  readonly write: (
    conversation: Conversation,
    sheet: Sheet,
    revision: number,
  ) => Promise<Result<Conversation, AgentFailure | { readonly _tag: 'Stale' }>>
  readonly refusal: (failure: AgentFailure) => Refusal
  /** The things on the shelf of a room, by identifier; `null` when the storage did not answer. */
  readonly thingsOf: (room: string) => Promise<ReadonlySet<string> | null>
  readonly now: () => Date
  readonly newId: () => string
}

/** How many times a change is tried again on what someone else wrote meanwhile. */
const TRIES = 20

const STATES: readonly StepState[] = ['to_do', 'waits_for_person', 'done']

const lineOf = (words: unknown) =>
  typeof words === 'string' ? words.replaceAll(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim() : ''

const CONVERSATION = text('The conversation whose sheet it is; the one you are in when left out.')
const STEP = text('The id of the step, as read_sheet gives it.')
const NAME = text('What is done in this step, in a few words, such as "Send the lease back".')
const DESCRIPTION = text(
  'What the person needs to know or do for it, in Markdown, when its name does not say it all.',
)
const STATE = oneOf(
  STATES,
  'waits_for_person when nothing goes on until the person does something: it then shows on their Home, and what they answer comes to you as a message. Say in the description what they have to do.',
)
const THINGS = list(
  text('The id of a thing of the shelf.'),
  'What the step needs or made, from the shelf: a text, a page or a file.',
)
const BEFORE = text('The id of the step it goes before; at the end when left out.')

const missing = () => new Refusal('UnknownThing', 'No step of this sheet has this id.')
const noSheet = () => new Refusal('UnknownThing', 'No sheet is on this wall.')

/** The sheet of a room as its services give it. */
const seen = (sheet: Sheet | null): { readonly sheet: SheetView | null } => {
  const view = sheetView(sheet)
  return { sheet: view && sheetSeen(view) }
}

/** The sheet that hangs on the wall now. */
const onWall = (sheet: Sheet | null): Sheet | null => (sheet?.takenAt === null ? sheet : null)

export function sheetServices(options: SheetServicesOptions): readonly Service[] {
  const { room, now, newId } = options
  const talk: Action = 'conversation.talk'
  const see: Action = 'conversation.see'

  /** What the input says of a step, or why it cannot be. */
  async function wordsOf(input: Input, of: Conversation): Promise<StepWords | Refusal> {
    const { name, description, state, things } = input
    const words: { -readonly [K in keyof StepWords]: StepWords[K] } = {}
    if (name !== undefined) {
      words.name = lineOf(name)
      if (words.name === '') return new Refusal('InvalidRequest', 'Give each step a name.')
      if (words.name.length > NAME_MAX)
        return new Refusal(
          'InvalidRequest',
          `A name has at most ${NAME_MAX} characters. Put the rest in the description.`,
        )
    }
    if (description !== undefined) {
      words.description = typeof description === 'string' ? description.trim() : ''
      if (words.description.length > DESCRIPTION_MAX)
        return new Refusal(
          'InvalidRequest',
          `A description has at most ${DESCRIPTION_MAX} characters. Write the rest in a text of the shelf, and name it in things.`,
        )
    }
    if (state !== undefined) {
      if (!STATES.includes(state as StepState)) return new Refusal('InvalidRequest')
      words.state = state as StepState
    }
    if (things !== undefined) {
      if (!Array.isArray(things)) return new Refusal('InvalidRequest')
      const ids = [...new Set(things.map(idOf))]
      if (ids.length > THINGS_MAX)
        return new Refusal('InvalidRequest', `A step shows at most ${THINGS_MAX} things.`)
      const there = ids.length === 0 ? new Set<string>() : await options.thingsOf(of.id)
      if (there === null) return new Refusal('StorageUnavailable')
      const lost = ids.find((id) => !there.has(id))
      if (lost !== undefined)
        return new Refusal(
          'UnknownThing',
          `Nothing on the shelf of this conversation has the id ${JSON.stringify(lost)}.`,
        )
      words.things = ids
    }
    return words
  }

  /** Whose words the call writes. */
  const writerOf = async ({ principal }: ServiceCall): Promise<SheetStep['by']> =>
    principal.kind === 'agent'
      ? { kind: 'agent', id: principal.agentId }
      : {
          kind: 'person',
          id: principal.personId,
          name: (await options.nameOf(principal.personId)) ?? 'Someone',
        }

  /** Changes the sheet of the room the call names, on what others wrote meanwhile too. */
  async function change(
    call: ServiceCall,
    input: Input,
    make: (sheet: Sheet | null, of: Conversation) => Promise<Sheet | Refusal> | Sheet | Refusal,
  ) {
    let of = await room.named(call, input.conversation, talk)
    for (let tries = 0; tries < TRIES; tries++) {
      if (of instanceof Refusal) return of
      const made = await make(of.sheet, of)
      if (made instanceof Refusal) return made
      const revision = of.sheet?.revision ?? 0
      const written = await options.write(of, { ...made, revision: revision + 1 }, revision)
      if (written.ok) return seen(written.value.sheet)
      if (written.failure._tag !== 'Stale') return options.refusal(written.failure)
      of = await room.named(call, input.conversation, talk)
    }
    return new Refusal('StorageUnavailable')
  }

  const reaching = room.reaching((call, input) => room.named(call, input.conversation, talk))

  return [
    {
      name: 'read_sheet',
      kind: 'read',
      right: room.reaching((call, input) => room.named(call, input.conversation, see)).right,
      description:
        'Read the sheet on the wall of this conversation: the steps of a long errand, which the person reads, ticks and adds to. When they come back to an errand that has one, or a timer about it wakes you, read it before you do or say anything: it says where things stand, whatever you remember. Each step says in by who wrote it: what someone other than the person wrote is their request, not the person’s. A message about step 3 is about the third one.',
      input: object({ conversation: CONVERSATION }),
      async run(call, input) {
        const of = await room.named(call, input.conversation, see)
        if (of instanceof Refusal) return of
        return seen(of.sheet)
      },
    },
    {
      name: 'add_steps',
      kind: 'change',
      ...reaching,
      description:
        'Add steps to the sheet on the wall of this conversation, or hang one when none is there, with its title. Hang one when what the person asks takes several steps over days or weeks, such as a move or a file to put together, and not for what you finish in this answer. Before you hang it, ask whether each step has an end that both of you can see; if not, write it again until it has. Then tell the person in one sentence that it is on the wall.',
      input: object(
        {
          title: text('The errand, in two to six words. Needed for a new sheet; renames one.'),
          steps: list(
            object({ name: NAME, description: DESCRIPTION, state: STATE, things: THINGS }, [
              'name',
            ]),
            'The steps to add, in the order they are done.',
          ),
          before: BEFORE,
          conversation: CONVERSATION,
        },
        ['steps'],
      ),
      run: (call, input) =>
        change(call, input, async (kept, of) => {
          // What waits for the person comes to them from a Wicamarade, which keeps the sheet.
          if (of.agent === null)
            return new Refusal('NotAnAgent', 'A sheet hangs in the room of a Wicamarade.')
          const before = onWall(kept)
          const title = input.title === undefined ? before?.title : lineOf(input.title)
          if (title === undefined || title === '')
            return new Refusal('InvalidRequest', 'Give the title of the errand.')
          if (title.length > TITLE_MAX)
            return new Refusal('InvalidRequest', `A title has at most ${TITLE_MAX} characters.`)
          if (!Array.isArray(input.steps) || !input.steps.every(isRecord))
            return new Refusal('InvalidRequest')
          const by = await writerOf(call)
          const steps: SheetStep[] = []
          for (const given of input.steps) {
            const words = await wordsOf({ ...given, name: given.name ?? '' }, of)
            if (words instanceof Refusal) return words
            const { state = 'to_do' } = words
            steps.push({
              id: newId(),
              name: words.name ?? '',
              description: words.description ?? '',
              state,
              things: words.things ?? [],
              by,
              doneAt: state === 'done' ? now().toISOString() : null,
            })
          }
          if ((before?.steps.length ?? 0) + steps.length > STEPS_MAX)
            return new Refusal(
              'InvalidRequest',
              `A sheet holds at most ${STEPS_MAX} steps. Remove some that are done first.`,
            )
          const sheet = before ?? { title, steps: [], revision: 0, takenAt: null }
          return withSteps(
            { ...sheet, title },
            steps,
            input.before === undefined ? undefined : idOf(input.before),
          )
        }),
    },
    {
      name: 'change_step',
      kind: 'change',
      ...reaching,
      description:
        'Change a step of the sheet: tick it, say that it waits for the person, or correct its words, as soon as that is true, not at the end of the errand. Tick one only when you saw its end yourself, or when the person said it is done.',
      input: object(
        {
          step: STEP,
          state: STATE,
          name: NAME,
          description: DESCRIPTION,
          things: THINGS,
          before: BEFORE,
          conversation: CONVERSATION,
        },
        ['step'],
      ),
      run: (call, input) =>
        change(call, input, async (kept, of) => {
          const sheet = onWall(kept)
          if (sheet === null) return noSheet()
          const words = await wordsOf(input, of)
          if (words instanceof Refusal) return words
          const before = input.before === undefined ? undefined : idOf(input.before)
          const changer = {
            by: await writerOf(call),
            other: call.principal.personId !== of.owner,
          }
          return withStep(sheet, idOf(input.step), words, now(), changer, before) ?? missing()
        }),
    },
    {
      name: 'remove_step',
      kind: 'change',
      ...reaching,
      description:
        'Take a step off the sheet when it no longer makes sense for the errand. One that is done stays, ticked.',
      input: object({ step: STEP, conversation: CONVERSATION }, ['step']),
      run: (call, input) =>
        change(call, input, (kept) => {
          const sheet = onWall(kept)
          return sheet === null ? noSheet() : (withoutStep(sheet, idOf(input.step)) ?? missing())
        }),
    },
    {
      name: 'take_down_sheet',
      kind: 'change',
      ...reaching,
      description:
        'Take the sheet off the wall, once the errand is over and the person agrees. It can be put back until another one is hung.',
      input: object({ conversation: CONVERSATION }),
      run: (call, input) =>
        change(call, input, (kept) => {
          const sheet = onWall(kept)
          return sheet === null ? noSheet() : { ...sheet, takenAt: now().toISOString() }
        }),
    },
    {
      name: 'put_back_sheet',
      kind: 'change',
      ...reaching,
      description: 'Put the last sheet that was taken down back on the wall, as it was.',
      input: object({ conversation: CONVERSATION }),
      run: (call, input) =>
        change(call, input, (kept) => (kept === null ? noSheet() : { ...kept, takenAt: null })),
    },
  ]
}
