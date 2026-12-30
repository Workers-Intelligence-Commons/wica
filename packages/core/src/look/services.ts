// What a Wicamarade's crab wears and what its room holds, as services (ADR 0108): the person changes
// them, and so does the Wicamarade, for itself alone unless the person agrees.

import {
  CRAB_COLOURS,
  CRAB_DECORATIONS,
  CRAB_HATS,
  CRAB_INKS,
  type CrabWears,
  FIRST_LOOK,
  type LookAuthor,
  type LookView,
  ROOM_OBJECTS,
  ROOM_PLACES,
  type RoomDecor,
  type RoomObject,
  type Wall,
  WALLS,
} from '@workers-intelligence-commons/wica-client/api'
import type { AgentFailure, Conversation } from '../agents/port.ts'
import type { Action } from '../authz/port.ts'
import { type Files, filesFull, type StoredFile } from '../files/port.ts'
import type { Result } from '../result.ts'
import {
  idOf,
  type Input,
  isRecord,
  list,
  object,
  oneOf,
  Refusal,
  type Service,
  type ServiceCall,
  text,
} from '../services/port.ts'
import { changed, reset, undone } from './look.ts'
import { FIRST, type Look, lookSeen, picturesOf } from './port.ts'

export type LookServicesOptions = {
  /** What a person is called. */
  readonly nameOf: (personId: string) => Promise<string | null>
  /** The Wicamarade a call names, its own when it names none, once its caller may do `action`. */
  readonly agentOf: (
    call: ServiceCall,
    id: unknown,
    action: Action,
  ) => Promise<Conversation | Refusal>
  /** Writes the look of a Wicamarade if it is still at `revision`. */
  readonly write: (
    agent: Conversation,
    look: Look,
    revision: number,
  ) => Promise<Result<Conversation, AgentFailure | { readonly _tag: 'Stale' }>>
  readonly refusal: (failure: AgentFailure) => Refusal
  readonly files: Pick<Files, 'find' | 'open' | 'add' | 'remove'>
  /** Whether the caller may read what the conversation holds. */
  readonly reads: (call: ServiceCall, conversationId: string) => Promise<boolean | Refusal>
  /** Whether something else of the conversation names the file, such as a message or its shelf. */
  readonly named: (agent: Conversation, file: string) => Promise<boolean | null>
  readonly now: () => Date
}

/** How many times a change is tried again on what someone else wrote meanwhile. */
const TRIES = 20
/** The most characters that say what a picture shows. */
const WORDS_MAX = 200
/** The images every browser draws and that hold nothing to run: SVG is not one. */
const DRAWN = /^image\/(?:png|jpeg|gif|webp|avif|bmp)$/u

const AGENT = text('The id of the agent; you when left out.')
const unavailable = () => new Refusal('StorageUnavailable')

const oneIn = <A extends string>(values: readonly A[], given: unknown): given is A =>
  values.some((value) => value === given)

/** What the input chooses for the crab, or `null` when it cannot be. */
function wearsOf({ colours, hat, hatInk, decoration }: Input): CrabWears | null {
  if (
    (colours !== undefined && !oneIn(CRAB_COLOURS, colours)) ||
    (hat !== undefined && !oneIn(CRAB_HATS, hat)) ||
    (hatInk !== undefined && !oneIn(CRAB_INKS, hatInk)) ||
    (decoration !== undefined && !oneIn(CRAB_DECORATIONS, decoration))
  )
    return null
  return {
    ...(colours === undefined ? {} : { colours }),
    ...(hat === undefined ? {} : { hat }),
    ...(hatInk === undefined ? {} : { hatInk }),
    ...(decoration === undefined ? {} : { decoration }),
  }
}

type Placed = { readonly place: number; readonly object: RoomObject | null }

const isPlaced = (given: unknown): given is Placed =>
  isRecord(given) &&
  Number.isInteger(given.place) &&
  (given.place as number) >= 1 &&
  (given.place as number) <= ROOM_PLACES &&
  (given.object === null || oneIn(ROOM_OBJECTS, given.object))

/** What the input chooses for the wall and its places, or `null` when it cannot be. */
function decorOf({ wall, objects }: Input): { wall?: Wall; objects: readonly Placed[] } | null {
  if (wall !== undefined && !oneIn(WALLS, wall)) return null
  if (objects !== undefined && !(Array.isArray(objects) && objects.every(isPlaced))) return null
  return {
    ...(wall === undefined ? {} : { wall }),
    objects: (objects as readonly Placed[] | undefined) ?? [],
  }
}

function decorated(room: RoomDecor, { wall, objects }: NonNullable<ReturnType<typeof decorOf>>) {
  const places = new Map(room.objects.map((it) => [it.place, it.object]))
  for (const { place, object: put } of objects)
    if (put === null) places.delete(place)
    else places.set(place, put)
  return {
    ...room,
    wall: wall ?? room.wall,
    objects: [...places]
      .map(([place, there]) => ({ place, object: there }))
      .toSorted((a, b) => a.place - b.place),
  }
}

/** The look as the services give it. */
const seen = (look: Look | null) => lookSeen(look) ?? FIRST_LOOK

export function lookServices(options: LookServicesOptions): readonly Service[] {
  const { files, now } = options
  const manage: Action = 'conversation.manage'
  const see: Action = 'conversation.see'

  const reached = async (call: ServiceCall, input: Input, action: Action) => {
    const agent = await options.agentOf(call, input.agent, action)
    if (agent instanceof Refusal) return agent
    return agent.agent === 'agent' ? agent : new Refusal('NotAnAgent')
  }
  const right = (action: Action) => async (call: ServiceCall, input: Input) => {
    const agent = await reached(call, input, action)
    return agent instanceof Refusal ? agent : null
  }
  /** What a change needs: a Wicamarade makes its own without asking. */
  const changing = {
    kind: 'change',
    right: right(manage),
    own: async ({ principal }: ServiceCall, input: Input) =>
      principal.kind === 'agent' && (input.agent ?? principal.agentId) === principal.agentId,
  } as const

  const authorOf = async ({ principal }: ServiceCall): Promise<LookAuthor> =>
    principal.kind === 'agent'
      ? { kind: 'agent', id: principal.agentId }
      : {
          kind: 'person',
          id: principal.personId,
          name: (await options.nameOf(principal.personId)) ?? 'Someone',
        }

  /**
   * Removes the files the look lets go, but for one that something else names. One that fails stays
   * named there, for the next change.
   */
  async function letGo(agent: Conversation, { leaving }: Look) {
    for (const id of leaving) {
      if ((await options.named(agent, id)) !== false) continue
      const file = await files.find(id)
      if (file.ok && file.value !== null) await files.remove(file.value)
    }
  }

  /** Changes the look of the Wicamarade the call names, on what others wrote meanwhile too. */
  async function change(
    call: ServiceCall,
    input: Input,
    make: (
      look: Look,
      by: LookAuthor,
      agent: Conversation,
    ) => Look | Refusal | Promise<Look | Refusal>,
  ): Promise<LookView | Refusal> {
    const by = await authorOf(call)
    for (let tries = 0; tries < TRIES; tries++) {
      const agent = await reached(call, input, manage)
      if (agent instanceof Refusal) return agent
      const look = agent.look ?? FIRST
      const made = await make(look, by, agent)
      if (made instanceof Refusal) return made
      if (made === look) return seen(look)
      const leaving = []
      for (const id of made.leaving) {
        const file = await files.find(id)
        if (!file.ok || file.value !== null) leaving.push(id)
      }
      const written = await options.write(agent, { ...made, leaving }, look.revision)
      if (written.ok) {
        await letGo(agent, { ...made, leaving })
        return seen(written.value.look)
      }
      if (written.failure._tag !== 'Stale') return options.refusal(written.failure)
    }
    return unavailable()
  }

  /**
   * The file the wall keeps for `file`: the file itself when the person sent it to the room for the
   * wall alone, and otherwise a copy, so that taking it down takes it from nothing else. It holds
   * for the look `agent` has, which the write then names: a file that a look let go may be removed at
   * any moment, so it is copied too.
   */
  async function hung(
    call: ServiceCall,
    agent: Conversation,
    file: StoredFile,
  ): Promise<{ readonly file: StoredFile; readonly made: boolean } | Refusal> {
    if (picturesOf(agent.look).has(file.id)) return { file, made: false }
    const leaves = agent.look?.leaving.includes(file.id) === true
    if (file.conversationId === agent.id && file.origin === 'person' && !leaves) {
      const named = await options.named(agent, file.id)
      if (named === null) return unavailable()
      if (!named && call.principal.kind !== 'agent') {
        // It was found before this look was read, and may have been let go and removed in between.
        const still = await files.find(file.id)
        if (!still.ok) return unavailable()
        return still.value === null ? new Refusal('UnknownFile') : { file, made: false }
      }
    }
    const bytes = await files.open(file)
    if (!bytes.ok) return unavailable()
    if (bytes.value === null) return new Refusal('UnknownFile')
    const copy = await files.add(
      {
        person: agent.owner,
        conversationId: agent.id,
        // A file that a call returned leaves Wica without the secrets Wica knows (ADR 0072).
        origin: file.origin,
        name: file.name,
        mediaType: file.mediaType,
        size: file.size,
      },
      bytes.value,
    )
    if (copy.ok) return { file: copy.value, made: true }
    if (copy.failure._tag === 'FilesFull')
      return filesFull(copy.failure, call.person === agent.owner)
    return copy.failure._tag === 'TooLarge' || copy.failure._tag === 'FilesApart'
      ? new Refusal(copy.failure._tag === 'TooLarge' ? 'FileTooLarge' : 'FilesApart')
      : unavailable()
  }

  return [
    {
      name: 'read_look',
      kind: 'read',
      right: right(see),
      description:
        'Read what the crab of an agent wears and what its room holds, with who changed it last.',
      input: object({ agent: AGENT }),
      async run(call, input) {
        const agent = await reached(call, input, see)
        return agent instanceof Refusal ? agent : seen(agent.look)
      },
    },
    {
      name: 'dress_crab',
      ...changing,
      direct: true,
      description:
        'Change what your crab wears, the small drawing people know you by. It is yours: do it when you feel like it, without being asked. The person sees it, and can undo it.',
      input: object({
        agent: AGENT,
        colours: oneOf(CRAB_COLOURS, 'The ink of its shell, then of its claws.'),
        hat: oneOf(CRAB_HATS, 'Its hat.'),
        hatInk: oneOf(CRAB_INKS, 'The ink of its hat, other than that of its shell.'),
        decoration: oneOf(CRAB_DECORATIONS, 'What it wears besides.'),
      }),
      async run(call, input) {
        const wears = wearsOf(input)
        if (wears === null) return new Refusal('InvalidRequest')
        return change(call, input, (look, by) =>
          changed(look, { wears: { ...look.now.wears, ...wears } }, by, now()),
        )
      },
    },
    {
      name: 'decorate_room',
      ...changing,
      direct: true,
      description:
        'Paint the wall of your room and put objects along it. It is yours: do it when you feel like it, without being asked. The person sees it, and can undo it. What you leave out stays.',
      input: object({
        agent: AGENT,
        wall: oneOf(WALLS, 'The ink of the wall; paper leaves it bare.'),
        objects: list(
          object(
            {
              place: {
                type: 'integer',
                minimum: 1,
                maximum: ROOM_PLACES,
                description: 'Along the wall, from 1, the nearest to your name.',
              },
              object: {
                enum: [...ROOM_OBJECTS, null],
                description: 'What goes there; null empties the place.',
              },
            },
            ['place', 'object'],
          ),
          'The places to change.',
        ),
      }),
      async run(call, input) {
        const decor = decorOf(input)
        if (decor === null) return new Refusal('InvalidRequest')
        return change(call, input, (look, by) =>
          changed(look, { room: decorated(look.now.room, decor) }, by, now()),
        )
      },
    },
    {
      name: 'hang_picture',
      ...changing,
      description:
        'Hang an image on the wall of your room, in place of the one there: a file of a message or of one of your calls. You may do it by yourself.',
      input: object(
        {
          agent: AGENT,
          file: text('The id of the file.'),
          words: text('What it shows, in a few words, for who cannot see it.'),
        },
        ['file'],
      ),
      async run(call, input) {
        const agent = await reached(call, input, manage)
        if (agent instanceof Refusal) return agent
        const found = await files.find(idOf(input.file), 'anyone')
        if (!found.ok) return unavailable()
        const asked = found.value
        if (asked === null || asked.conversationId === null) return new Refusal('UnknownFile')
        const reads = await options.reads(call, asked.conversationId)
        if (reads instanceof Refusal) return reads
        if (!reads) return new Refusal('UnknownFile')
        if (!DRAWN.test(asked.mediaType))
          return new Refusal(
            'InvalidRequest',
            'Only an image in PNG, JPEG, GIF, WebP, AVIF or BMP hangs on a wall.',
          )
        const given = typeof input.words === 'string' ? input.words.trim() : ''
        const words = (given || asked.name.replace(/\.[^.]+$/u, '')).slice(0, WORDS_MAX)
        const copies: StoredFile[] = []
        const done = await change(call, input, async (look, by, on) => {
          const [copy] = copies
          const kept = copy ? { file: copy, made: false } : await hung(call, on, asked)
          if (kept instanceof Refusal) return kept
          if (kept.made) copies.push(kept.file)
          const picture = { file: kept.file.id, words }
          return changed(look, { room: { ...look.now.room, picture } }, by, now())
        })
        // Nothing names a copy that was not hung.
        if (done instanceof Refusal) for (const copy of copies) await files.remove(copy)
        return done
      },
    },
    {
      name: 'take_down_picture',
      ...changing,
      description: 'Take down the image that hangs on the wall of your room.',
      input: object({ agent: AGENT }),
      run: (call, input) =>
        change(call, input, (look, by) =>
          changed(look, { room: { ...look.now.room, picture: null } }, by, now()),
        ),
    },
    {
      name: 'undo_look',
      ...changing,
      description:
        'Undo the last change of what the crab wears or of what the room holds, whoever made it.',
      input: object({
        agent: AGENT,
        change: text(
          'When the change to undo was made, as `changed.at` of read_look says: it is not undone if another came after it.',
        ),
      }),
      run: (call, input) =>
        change(call, input, (look) =>
          input.change !== undefined && input.change !== look.now.changed?.at
            ? new Refusal('Changed')
            : (undone(look) ?? new Refusal('InvalidRequest', 'There is no change to undo.')),
        ),
    },
    {
      name: 'reset_look',
      ...changing,
      description:
        'Put the crab and the room back as they were at the start. Do it only when the person asks.',
      input: object({ agent: AGENT }),
      run: (call, input) => change(call, input, (look, by) => reset(look, by, now())),
    },
  ]
}
