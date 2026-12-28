// How a person signs in and what acts for them, as services (ADR 0012, 0056): their name, their
// ways in, their API keys and the programs they connected. A key is a permission given to a program, so an agent only
// proposes one, and its token is shown to the person alone.

import {
  type MyWaysInView,
  type OtherAccessView,
  type PasskeyView,
  type ProgramView,
  type SecretField,
  type ToolRule,
} from '@workers-intelligence-commons/wica-client/api'
import type { Passkey, Removal, Right, StorageFailure } from './port.ts'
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
import type { Agents } from '../agents/port.ts'
import type { Clock } from './authenticator.ts'
import { ALL_RIGHTS, type AuthStores, clientName, type SignIn, within } from './port.ts'
import { maySendOrWake, ruleOfProgram } from './programs.ts'
import { hashToken, PREFIX, randomToken } from './tokens.ts'

export type AuthServicesOptions = {
  readonly stores: Pick<
    AuthStores,
    'people' | 'apiKeys' | 'oauth' | 'passwords' | 'passkeys' | 'sessions' | 'proofs'
  >
  /** How people come in; `null` on a Wica of one person. */
  readonly signIn: Pick<SignIn, 'way' | 'view'> | null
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
  /** Where the notifications of the person go; absent where no agent lives. */
  readonly notified?: Pick<
    Agents,
    'notificationSettings' | 'setNotificationSettings' | 'removeNotificationDevice'
  >
}

const NAME_MAX = 100
const nameOf = (value: unknown) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= NAME_MAX
    ? value.trim()
    : null
const unavailable = () => new Refusal('StorageUnavailable')

const passkeyView = ({ id, name, createdAt, usedAt }: Passkey): PasskeyView => ({
  id,
  name,
  createdAt: createdAt.toISOString(),
  usedAt: usedAt?.toISOString() ?? null,
})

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

/** What came of removing a way in. */
const removal = (removed: Result<Removal, StorageFailure>): Refusal | null =>
  !removed.ok
    ? unavailable()
    : removed.value === 'last'
      ? new Refusal('LastWayIn', 'Nothing else lets you in. Add another way first.')
      : removed.value === 'absent'
        ? new Refusal('NotFound')
        : null

export function authServices(options: AuthServicesOptions): readonly Service[] {
  const { stores, signIn, now } = options
  /** A guest has no account yet, so nothing signs them in and no program acts for them. */
  const right = async ({ principal, person }: ServiceCall) => {
    const guest = await stores.people.isGuest(person)
    if (!guest.ok) return unavailable()
    return guest.value
      ? new Refusal('Forbidden', 'Create your account first.')
      : options.rights.denyOwn(principal, 'settings.manage')
  }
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
  /** What lets the person in; `null` when the storage did not answer. */
  const waysOf = async (personId: string) => {
    const [person, password, passkeys] = await Promise.all([
      stores.people.get(personId),
      stores.passwords.of(personId),
      stores.passkeys.list(personId),
    ])
    if (!person.ok || !password.ok || !passkeys.ok || person.value === null) return null
    return { email: person.value.email, password: password.value, passkeys: passkeys.value }
  }
  /** Whether a link sent to their address lets the person in, while Wica sends emails. */
  const linkLetsIn = async (personId: string): Promise<boolean | null> => {
    const person = await stores.people.get(personId)
    if (!person.ok) return null
    const view = signIn?.view()
    return view?.way === 'wica' && view.emailLinks && person.value?.email != null
  }
  /**
   * What acts for the person or lets someone in as them, besides the browser that asks: its session
   * and the passkey it was opened with stay when the rest goes. An agent or a program asks from no
   * browser, so nothing stays then.
   */
  const othersOf = async ({ principal, person }: ServiceCall) => {
    const session = principal.kind === 'person' ? principal.session : undefined
    const [sessions, passkeys, programs, ways, link] = await Promise.all([
      stores.sessions.list(person, now()),
      stores.passkeys.list(person),
      programsOf(person),
      stores.passwords.of(person),
      linkLetsIn(person),
    ])
    if (!sessions.ok || !passkeys.ok || !ways.ok || link === null) return unavailable()
    if (programs instanceof Refusal) return programs
    const here = sessions.value.find((it) => it.tokenHash === session)
    const used = passkeys.value.find((it) => it.id === here?.passkeyId)
    // Without anything else to come in with, which of their passkeys goes is theirs to say.
    const passkeysStay = used === undefined && ways.value === null && !link
    return {
      session,
      programs,
      passkeysStay,
      sessions: sessions.value.filter((it) => it.tokenHash !== session),
      passkeys: passkeys.value.filter((it) => it.id !== used?.id),
    }
  }
  /** Where the notifications of the person go, but to their confirmed address. */
  const placesOf = async (person: string) => {
    if (!options.notified) return []
    const [settings, found] = await Promise.all([
      options.notified.notificationSettings(person),
      stores.people.get(person),
    ])
    if (!settings.ok || !found.ok) return unavailable()
    return settings.value.targets.filter(
      (it) => it.channel !== 'email' || it.address.toLowerCase() !== found.value?.email,
    )
  }
  /** Ends the notifications of the person everywhere but at `endpoint` and their own address. */
  const quiet = async (person: string, endpoint: string | null): Promise<Refusal | null> => {
    const places = await placesOf(person)
    if (places instanceof Refusal) return places
    const others = places.filter((it) => it.channel !== 'web-push' || it.endpoint !== endpoint)
    const { notified } = options
    if (others.length === 0 || !notified) return null
    for (const it of others)
      if (it.channel === 'web-push') {
        const removed = await notified.removeNotificationDevice(person, it.endpoint)
        if (!removed.ok) return unavailable()
      }
    const kept = await notified.notificationSettings(person)
    if (!kept.ok) return unavailable()
    const set = await notified.setNotificationSettings(
      person,
      {
        quietHours: kept.value.quietHours,
        targets: kept.value.targets.filter(
          (it) =>
            !others.some(
              (other) =>
                (other.channel === 'email' &&
                  it.channel === 'email' &&
                  other.address === it.address) ||
                (other.channel === 'ntfy' &&
                  it.channel === 'ntfy' &&
                  other.server === it.server &&
                  other.topic === it.topic),
            ),
        ),
        // Nothing new is set, so no address waits for a link.
      },
      () => '',
    )
    return set.ok ? null : unavailable()
  }
  /** What lets a person in is theirs to set only where Wica itself lets people in (ADR 0081). */
  const waysIn: readonly Service[] = [
    {
      name: 'list_ways_in',
      kind: 'read',
      right,
      description:
        'List what lets the person in to Wica: their confirmed email address, whether they have a password, and their passkeys. They add one themself in their settings, under Profile.',
      input: NOTHING,
      async run({ person }) {
        const ways = await waysOf(person)
        if (ways === null) return unavailable()
        return {
          email: ways.email,
          password: ways.password && { address: ways.password.address },
          passkeys: ways.passkeys.map(passkeyView),
        } satisfies MyWaysInView
      },
    },
    {
      name: 'remove_passkey',
      kind: 'always',
      right,
      description:
        'Remove a passkey of the person, which no longer lets them in; their last way in stays.',
      input: object({ passkey: text('The id of the passkey, from list_ways_in.') }, ['passkey']),
      async run({ person }, input) {
        const otherWay = await linkLetsIn(person)
        if (otherWay === null) return unavailable()
        return removal(await stores.passkeys.remove(person, idOf(input.passkey), { otherWay }))
      },
    },
    {
      name: 'remove_password',
      kind: 'always',
      right,
      description:
        'Remove the password of the person, which no longer lets them in; their last way in stays.',
      input: NOTHING,
      async run({ person }) {
        const otherWay = await linkLetsIn(person)
        if (otherWay === null) return unavailable()
        return removal(await stores.passwords.remove(person, { otherWay }))
      },
    },
    {
      name: 'list_other_access',
      kind: 'read',
      right,
      description:
        'List what has access to the account of the person besides the browser they are in: other browsers signed in, passkeys, API keys, connected programs, and where their notifications go.',
      input: NOTHING,
      async run(call) {
        const others = await othersOf(call)
        if (others instanceof Refusal) return others
        const places = await placesOf(call.person)
        if (places instanceof Refusal) return places
        return {
          browsers: others.sessions.map((it) => ({ signedInAt: it.signedInAt.toISOString() })),
          passkeys: others.passkeys.map(passkeyView),
          programs: others.programs,
          notified: places.map((it) =>
            it.channel === 'web-push'
              ? it.name
              : it.channel === 'email'
                ? it.address
                : `${it.topic} on ${it.server}`,
          ),
          passkeysStay: others.passkeysStay && others.passkeys.length > 0,
        } satisfies OtherAccessView
      },
    },
    {
      name: 'disconnect_everything_else',
      kind: 'always',
      right,
      description:
        'End everything that has access to the account of the person: browsers signed in, passkeys, API keys, connected programs, and notifications sent elsewhere than to their confirmed address. In their settings, under Profile, they do it themself and stay signed in where they are; from here, they sign in again everywhere.',
      input: object({
        endpoint: text(
          'The browser whose notifications stay, by its endpoint; none when left out.',
        ),
      }),
      says: async ({ principal }) =>
        principal.kind === 'person' && principal.session !== undefined
          ? 'Disconnect everything that has access to your account, but this browser.'
          : 'Disconnect everything that has access to your account: your passkeys, your keys, your programs, and every browser, this one included. You then sign in again.',
      async run(call, input) {
        const others = await othersOf(call)
        if (others instanceof Refusal) return others
        const { person } = call
        const otherWay = await linkLetsIn(person)
        if (otherWay === null) return unavailable()
        const steps = [
          // Links and challenges first: one of them would let someone in again.
          () => stores.proofs.forgetOf(person),
          () => stores.apiKeys.revokeAll(person, now()),
          () => stores.oauth.signOutAll(person),
          () => stores.sessions.closeAll(person, others.session),
          ...(others.passkeysStay
            ? []
            : others.passkeys.map(
                ({ id }) =>
                  () =>
                    stores.passkeys.remove(person, id, { otherWay }),
              )),
        ]
        for (const step of steps) if (!(await step()).ok) return unavailable()
        const quieted = await quiet(
          person,
          typeof input.endpoint === 'string' ? input.endpoint : null,
        )
        if (quieted) return quieted
        // A rule of a program that is gone answers nothing any more.
        const gone = new Set(others.programs.map((it) => it.program))
        return changeRules(person, (rules) =>
          rules.filter((rule) => rule.program === undefined || !gone.has(rule.program)),
        )
      },
    },
  ]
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
    ...(signIn?.way === 'wica' ? waysIn : []),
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
