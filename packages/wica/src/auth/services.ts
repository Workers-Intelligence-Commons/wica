// How a person signs in and what acts for them, as services (ADR 0012, 0056): their name, their
// ways to sign in, their API keys and the programs they connected. A key is a permission given to a program, so an agent only
// proposes one, and its token is shown to the person alone.

import {
  type ProgramView,
  type SecretField,
  type ToolRule,
} from '@workers-intelligence-commons/wica-client/api'
import type { Right } from './port.ts'
import type { Rights } from '../authz/port.ts'
import type { Result } from '../result.ts'
import {
  idOf,
  type Input,
  list,
  NOTHING,
  object,
  quoted,
  quotedAmong,
  quotedList,
  Refusal,
  type Service,
  type ServiceCall,
  text,
  UNTIL_INPUT,
  untilOf,
  WithSecret,
} from '../services/port.ts'
import { type Clock, guestPersonId } from './authenticator.ts'
import { ALL_RIGHTS, type AuthStores, clientName, type SignInMethod, within } from './port.ts'
import { maySendOrWake, ruleOfProgram } from './programs.ts'
import { hashToken, PREFIX, randomToken } from './tokens.ts'

export type AuthServicesOptions = {
  readonly stores: Pick<AuthStores, 'people' | 'apiKeys' | 'oauth'>
  readonly methods: readonly Pick<SignInMethod, 'id' | 'label'>[]
  readonly rights: Pick<Rights, 'denyOwn'>
  readonly now: Clock
  /** The person's rules on tool calls; absent where no agent lives. */
  readonly rules?: {
    readonly permissionRules: (
      personId: string,
    ) => Promise<Result<readonly ToolRule[], { readonly _tag: string }>>
    readonly setPermissionRules: (
      personId: string,
      rules: readonly ToolRule[],
    ) => Promise<Result<unknown, { readonly _tag: string }>>
  }
}

const NAME_MAX = 100
const nameOf = (value: unknown) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= NAME_MAX
    ? value.trim()
    : null
const unavailable = () => new Refusal('StorageUnavailable')

const rightsIn = (input: Input): readonly Right[] =>
  Array.isArray(input.rights) && input.rights.every((it) => typeof it === 'string')
    ? (input.rights as string[])
    : [ALL_RIGHTS]

/**
 * What the person is asked once about a key, as about a program they connect (ADR 0056): whether
 * what uses it sends messages and sets timers without asking each time.
 */
const UNASKED: SecretField = {
  name: 'unasked',
  label:
    'May programs with this key send messages to your Wicamarades and set timers without asking you each time?',
  options: [
    { value: 'pending', label: 'Ask me each time' },
    { value: 'allow', label: 'Without asking' },
  ],
}

export function authServices(options: AuthServicesOptions): readonly Service[] {
  const { stores, methods, now } = options
  /** A guest has no account yet, so nothing signs them in and no program acts for them. */
  const right = async ({ principal, person }: ServiceCall) =>
    person.startsWith(guestPersonId(''))
      ? new Refusal('Forbidden', 'Create your account first.')
      : options.rights.denyOwn(principal, 'settings.manage')
  const keyNamed = async (person: string, id: unknown) => {
    const keys = await stores.apiKeys.list(person)
    if (!keys.ok) return unavailable()
    const key = keys.value.find((it) => it.id === id)
    return key === undefined
      ? new Refusal('NotFound')
      : { ...key, said: quotedAmong(key, keys.value) }
  }
  /** The programs that act for the person now: those signed in, then those given a key. */
  const programsOf = async (person: string): Promise<readonly ProgramView[] | Refusal> => {
    const [signedIn, keys] = await Promise.all([
      stores.oauth.signedIn(person, now()),
      stores.apiKeys.list(person),
    ])
    if (!signedIn.ok || !keys.ok) return unavailable()
    const at = now()
    return [
      ...signedIn.value.map(({ clientId, name, rights }) => ({
        program: `client:${clientId}`,
        name: clientName({ id: clientId, name }),
        way: 'signed-in' as const,
        rights,
      })),
      ...keys.value
        .filter((key) => key.expiresAt === null || key.expiresAt > at)
        .map(({ id, name, rights }) => ({
          program: `key:${id}`,
          name,
          way: 'key' as const,
          rights,
        })),
    ]
  }
  const programNamed = async (person: string, program: unknown) => {
    const programs = await programsOf(person)
    if (programs instanceof Refusal) return programs
    const found = programs.find((it) => it.program === program)
    return found === undefined
      ? new Refusal('NotFound')
      : {
          ...found,
          said: quotedAmong(
            { id: found.program, name: found.name },
            programs.map((it) => ({ id: it.program, name: it.name })),
          ),
        }
  }
  /** Changes the rules of the person, where agents live. */
  const changeRules = async (
    person: string,
    change: (rules: readonly ToolRule[]) => readonly ToolRule[],
  ): Promise<Refusal | null> => {
    if (!options.rules) return null
    const rules = await options.rules.permissionRules(person)
    if (!rules.ok) return unavailable()
    const changed = change(rules.value)
    if (changed.length === rules.value.length) return null
    const kept = await options.rules.setPermissionRules(person, changed)
    return kept.ok ? null : unavailable()
  }
  return [
    {
      name: 'rename_person',
      kind: 'change',
      right,
      description: 'Change the name of the person, which others on this Wica see.',
      input: object({ name: text('The new name.') }, ['name']),
      async run({ person }, input) {
        const name = nameOf(input.name)
        if (name === null) return new Refusal('InvalidName')
        const renamed = await stores.people.rename(person, name)
        return renamed.ok ? null : unavailable()
      },
    },
    {
      name: 'list_sign_in_methods',
      kind: 'read',
      right,
      description: 'List the ways the person signs in to Wica.',
      input: NOTHING,
      async run({ person }) {
        const found = await stores.people.identities(person)
        return found.ok ? { identities: found.value } : unavailable()
      },
    },
    {
      // The next sign-in of this browser adds its identity to the person, so it is a step of
      // signing in, which the person does themself (ADR 0056).
      name: 'link_sign_in_method',
      kind: 'answer',
      right,
      description: 'Add a way to sign in: the next sign-in with it, in this browser, is kept.',
      input: object({ method: text('The sign-in method.') }, ['method']),
      async run(_call, { method }) {
        return methods.some((it) => it.id === method) ? { method } : new Refusal('UnknownMethod')
      },
    },
    {
      name: 'remove_sign_in_method',
      kind: 'always',
      right,
      description: 'Remove one of the ways the person signs in to Wica; the last one stays.',
      input: object(
        {
          provider: text('The provider, from list_sign_in_methods.'),
          subject: text('The subject, from list_sign_in_methods.'),
        },
        ['provider', 'subject'],
      ),
      async run({ person }, input) {
        const identity = { provider: idOf(input.provider), subject: idOf(input.subject) }
        const removed = await stores.people.unlink(person, identity)
        if (!removed.ok)
          return new Refusal(
            removed.failure._tag === 'LastIdentity' ? 'LastIdentity' : 'StorageUnavailable',
          )
        return removed.value ? null : new Refusal('NotFound')
      },
    },
    {
      name: 'list_api_keys',
      kind: 'read',
      right,
      description:
        'List the API keys of the person, which let their programs act for them: names, rights and ends, never a key itself.',
      input: NOTHING,
      async run({ person }) {
        const keys = await stores.apiKeys.list(person)
        return keys.ok ? { keys: keys.value } : unavailable()
      },
    },
    {
      name: 'create_api_key',
      kind: 'permission',
      right,
      makesSecret: true,
      description:
        'Create an API key, which lets a program act for the person. The key is shown once, to the person alone.',
      input: object(
        {
          name: text('What the key is for.'),
          rights: list(
            { type: 'string' },
            'What it may do: `wica` for everything the person may, the default, or narrower rights.',
          ),
          until: UNTIL_INPUT,
          unasked: text('The answer of the person, who gives it themself.'),
        },
        ['name'],
      ),
      // Rights that cannot be read ask the question too.
      secrets: async ({ person }, input) =>
        (await maySendOrWake(options.rights, person, rightsIn(input))) === false ? [] : [UNASKED],
      async says(_call, input) {
        const name = nameOf(input.name)
        if (name === null) return new Refusal('InvalidName')
        const rights = rightsIn(input)
        return rights.includes(ALL_RIGHTS)
          ? `Create a key named ${quoted(name)} that lets a program do in Wica everything you can, under your rules.`
          : `Create a key named ${quoted(name)} that lets a program act for you, only for: ${quotedList(rights)}.`
      },
      async run({ principal, person, secrets }, input) {
        const name = nameOf(input.name)
        if (name === null) return new Refusal('InvalidName')
        const answer = secrets?.unasked
        if (answer !== undefined && answer !== 'allow' && answer !== 'pending')
          return new Refusal('InvalidRequest')
        const rights = rightsIn(input)
        if (rights.length === 0 || !within(rights, principal.rights))
          return new Refusal('RightsTooWide')
        const until = untilOf(input, now())
        if (until instanceof Refusal) return until
        const token = randomToken(PREFIX.apiKey)
        const key = {
          id: crypto.randomUUID(),
          name,
          rights,
          createdAt: now(),
          expiresAt: until,
        }
        const created = await stores.apiKeys.create({
          ...key,
          personId: person,
          tokenHash: await hashToken(token),
        })
        if (!created.ok) return unavailable()
        if (answer !== undefined) {
          const rule = ruleOfProgram(`key:${key.id}`, name, answer)
          const ruled = await changeRules(person, (rules) => [rule, ...rules])
          if (ruled) {
            // Nobody saw its token yet, so a key left behind opens nothing.
            await stores.apiKeys.revoke(person, key.id, now())
            return ruled
          }
        }
        // The token is shown once: Wica keeps only its hash.
        return new WithSecret({ key }, { key, token })
      },
    },
    {
      name: 'rename_api_key',
      kind: 'change',
      right,
      description: 'Rename an API key of the person.',
      input: object(
        { key: text('The id of the key, from list_api_keys.'), name: text('The new name.') },
        ['key', 'name'],
      ),
      async run({ person }, input) {
        const name = nameOf(input.name)
        if (name === null) return new Refusal('InvalidName')
        const renamed = await stores.apiKeys.rename(person, idOf(input.key), name)
        if (!renamed.ok) return unavailable()
        return renamed.value ? null : new Refusal('NotFound')
      },
    },
    {
      name: 'revoke_api_key',
      kind: 'permission',
      right,
      description:
        'Revoke an API key of the person: the programs that use it stop at once, for good.',
      input: object({ key: text('The id of the key, from list_api_keys.') }, ['key']),
      async says({ person }, input) {
        const key = await keyNamed(person, input.key)
        return key instanceof Refusal
          ? key
          : `Revoke the key ${key.said}: the programs that use it stop at once, for good.`
      },
      async run({ person }, input) {
        const revoked = await stores.apiKeys.revoke(person, idOf(input.key), now())
        if (!revoked.ok) return unavailable()
        if (!revoked.value) return new Refusal('NotFound')
        // A rule of a key that is gone answers nothing any more.
        const program = `key:${idOf(input.key)}`
        return changeRules(person, (rules) => rules.filter((rule) => rule.program !== program))
      },
    },
    {
      name: 'list_programs',
      kind: 'read',
      right,
      description:
        'List the programs connected to Wica that act for the person: those they signed in, and those given one of their API keys.',
      input: NOTHING,
      async run({ person }) {
        const programs = await programsOf(person)
        return programs instanceof Refusal ? programs : { programs }
      },
    },
    {
      name: 'disconnect_program',
      kind: 'permission',
      right,
      description:
        'Disconnect a program from Wica, from list_programs: it stops acting for the person at once, and signs in again or gets a new key to come back.',
      input: object(
        { program: text('The program, from list_programs, such as `client:<id>` or `key:<id>`.') },
        ['program'],
      ),
      async says({ person }, input) {
        const program = await programNamed(person, input.program)
        return program instanceof Refusal
          ? program
          : `Disconnect ${program.said}: it stops acting for you at once.`
      },
      async run({ person }, input) {
        const program = await programNamed(person, input.program)
        if (program instanceof Refusal) return program
        const [way, id] = [program.way, program.program.slice(program.program.indexOf(':') + 1)]
        const ended =
          way === 'key'
            ? await stores.apiKeys.revoke(person, id, now())
            : await stores.oauth.signOut(person, id)
        if (!ended.ok) return unavailable()
        if (!ended.value) return new Refusal('NotFound')
        // A rule of a program that is gone answers nothing any more.
        return changeRules(person, (rules) =>
          rules.filter((rule) => rule.program !== program.program),
        )
      },
    },
  ]
}
