// The environment variables of a Wica that several people reach, all of them (ADR 0080): what it
// needs to run, to know its address, to find its database and to let people in. Everything else is
// a setting an administrator changes on the screen. They are read once, as Wica starts, and all that
// is wrong is told at once.

import { safeAddress } from '../auth/origin.ts'
import { Config, ConfigProvider, Effect, Result as Outcome, Schema } from 'effect'
import { fail, ok, type Result } from '../result.ts'
import { environmentMasterKey } from '../secrets/adapters/environment/master-key.ts'
import type { MasterKey } from '../secrets/port.ts'
import { sentence } from '../told.ts'
import type { SignInChoice } from './sign-in.ts'

/** The environment variables Wica was started with. */
export type Variables = Readonly<Record<string, string | undefined>>

/** Each variable, with what it is for. */
export const VARIABLES = {
  WICA_URL: 'The address people open Wica at, such as https://wica.example.org.',
  WICA_DATABASE_URL:
    'The Postgres database, such as postgresql://wica:password@db:5432/wica. Cloudflare has its own and takes none.',
  WICA_MASTER_KEY:
    'The key that encrypts every secret Wica keeps: 32 random bytes in base64. To change it, write the new key, a comma, then the old one.',
  PORT: 'The port Wica listens on; 3000 when it is not set.',
  WICA_INTERFACE_URL:
    'The address of the interface when it is not at the root of WICA_URL, such as https://wica.app/space.',
  WICA_SIGN_IN:
    'How people come in: wica, the default, where Wica lets them in itself with a passkey, a password or a link by email, or sso, through one OpenID Connect provider.',
  WICA_SSO_URL:
    'With WICA_SIGN_IN=sso: the address of the provider, its issuer, such as https://id.example.org/realms/team.',
  WICA_SSO_CLIENT_ID: 'With WICA_SIGN_IN=sso: the identifier of the client made for Wica there.',
  WICA_SSO_CLIENT_SECRET: 'With WICA_SIGN_IN=sso: the secret of that client.',
} as const satisfies Readonly<Record<string, string>>

export type VariableName = keyof typeof VARIABLES

/** What the variables say once they are all right. */
export type ReadVariables = {
  readonly url: string
  readonly databaseUrl: string
  readonly port: number
  readonly masterKey: MasterKey
  /** The interface's address, its origin and base path (ADR 0041); `''` at the root of `url`. */
  readonly interfaceAddress: string
  /** How people come in (ADR 0081). */
  readonly signIn: SignInChoice
}

const parsed = (value: string): URL | null => (URL.canParse(value) ? new URL(value) : null)
const isWeb = (url: URL | null): url is URL => url !== null && /^https?:$/u.test(url.protocol)

/** A text that passes `check`. */
const checked = (check: (value: string) => boolean) =>
  Schema.String.pipe(Schema.check(Schema.makeFilter(check)))

const keysOf = (value: string) => value.split(',').map((key) => key.trim())

const masterKeyOf = (value: string): MasterKey => {
  const [current = '', ...previous] = keysOf(value)
  return environmentMasterKey({ current, previous })
}

const opensSecrets = (value: string): boolean => {
  try {
    masterKeyOf(value)
    return true
  } catch {
    return false
  }
}

const address = checked((value) => {
  const url = parsed(value)
  return isWeb(url) && url.pathname === '/' && !url.search && !url.hash && !url.username
})
const database = checked((value) => {
  const url = parsed(value)
  return url !== null && /^postgres(?:ql)?:$/u.test(url.protocol) && url.hostname !== ''
})
const page = checked((value) => {
  const url = parsed(value)
  return isWeb(url) && !url.search && !url.hash && !url.username
})
const port = checked((value) => /^\d{1,5}$/u.test(value) && +value >= 1 && +value <= 65_535)

type Rule = {
  readonly name: VariableName
  readonly schema: ReturnType<typeof checked>
  /** What is accepted, as the end of "Give …". */
  readonly accepted: string
  readonly needed: boolean
}

const rules = (platform: 'node' | 'cloudflare'): readonly Rule[] => [
  {
    name: 'WICA_URL',
    schema: address,
    accepted:
      'the address people open Wica at, with http:// or https:// and nothing after the name, such as https://wica.example.org',
    needed: true,
  },
  ...(platform === 'node'
    ? [
        {
          name: 'WICA_DATABASE_URL',
          schema: database,
          accepted:
            'the address of a Postgres database, such as postgresql://wica:password@db:5432/wica',
          needed: true,
        } as const,
        {
          name: 'PORT',
          schema: port,
          accepted: 'a whole number from 1 to 65535, or remove it to use 3000',
          needed: false,
        } as const,
      ]
    : []),
  {
    name: 'WICA_MASTER_KEY',
    schema: checked(opensSecrets),
    accepted:
      '32 random bytes in base64, which the command "openssl rand -base64 32" makes. After a comma come the keys it replaced, if there are any',
    needed: true,
  },
  {
    name: 'WICA_INTERFACE_URL',
    schema: page,
    accepted:
      'the address of the interface, such as https://wica.app/space, or remove it when the interface is at WICA_URL',
    needed: false,
  },
  {
    name: 'WICA_SIGN_IN',
    schema: checked((value) => value === 'wica' || value === 'sso'),
    accepted:
      'wica, where Wica lets people in itself, or sso, through an OpenID Connect provider, or remove it, which means wica',
    needed: false,
  },
]

/** What an SSO needs, all of it: without one of them nobody could come in. */
const ssoRules: readonly Rule[] = [
  {
    name: 'WICA_SSO_URL',
    schema: checked((value) => {
      const url = parsed(value)
      return isWeb(url) && safeAddress(value) && !url.search && !url.hash && !url.username
    }),
    accepted:
      'the https address of the OpenID Connect provider (http only on this computer), the one before /.well-known/openid-configuration, such as https://id.example.org/realms/team',
    needed: true,
  },
  {
    name: 'WICA_SSO_CLIENT_ID',
    schema: checked((value) => value.trim() !== ''),
    accepted: 'the identifier of the client made for Wica at the provider',
    needed: true,
  },
  {
    name: 'WICA_SSO_CLIENT_SECRET',
    schema: checked((value) => value.trim() !== ''),
    accepted: 'the secret of the client made for Wica at the provider',
    needed: true,
  },
]

/** The sentence of a variable that is not set, or whose value is not taken. It never says the value. */
const wrong = ({ name, accepted }: Rule, set: boolean) =>
  `${name} ${set ? 'has a value Wica cannot use' : 'is not set'}. Give ${accepted}.`

/** Everything that is wrong, a sentence each. */
export type WrongVariables = {
  readonly _tag: 'WrongVariables'
  readonly problems: readonly string[]
}

/** Reads the variables, or tells everything that is wrong with them, a sentence each. */
export async function readVariables(
  env: Variables,
  platform: 'node' | 'cloudflare',
): Promise<Result<ReadVariables, WrongVariables>> {
  // A variable set to nothing, as in a file to fill in, is one that is not set.
  const given = Object.fromEntries(Object.entries(env).filter(([, value]) => value)) as Record<
    string,
    string
  >
  const provider = ConfigProvider.fromUnknown(given)
  const sso = given.WICA_SIGN_IN === 'sso'
  const asked = [...rules(platform), ...(sso ? ssoRules : [])].filter(
    (rule) => rule.needed || rule.name in given,
  )
  // Whoever set them expects people to come in through the SSO.
  const idle = ssoRules.map(({ name }) => name).filter((name) => !sso && name in given)
  const checks = [
    ...asked.map((rule) =>
      Config.schema(rule.schema, rule.name)
        .parse(provider)
        .pipe(
          Effect.asVoid,
          Effect.mapError(() => wrong(rule, rule.name in given)),
        ),
    ),
    ...idle.map((name) =>
      Effect.fail(
        `${name} is set, but Wica lets people in itself. Set WICA_SIGN_IN to sso, or remove ${name}.`,
      ),
    ),
  ]
  const outcome = await Effect.runPromise(
    Effect.result(Effect.validate(checks, (check) => check, { discard: true })),
  )
  if (Outcome.isFailure(outcome)) return fail({ _tag: 'WrongVariables', problems: outcome.failure })
  const interfaceUrl = parsed(given.WICA_INTERFACE_URL ?? '')
  return ok({
    url: new URL(given.WICA_URL as string).origin,
    databaseUrl: given.WICA_DATABASE_URL ?? '',
    port: Number(given.PORT ?? 3000),
    masterKey: masterKeyOf(given.WICA_MASTER_KEY as string),
    interfaceAddress: interfaceUrl
      ? `${interfaceUrl.origin}${interfaceUrl.pathname.replace(/\/+$/u, '')}`
      : '',
    signIn: sso
      ? {
          way: 'sso',
          url: given.WICA_SSO_URL as string,
          clientId: (given.WICA_SSO_CLIENT_ID as string).trim(),
          clientSecret: (given.WICA_SSO_CLIENT_SECRET as string).trim(),
        }
      : { way: 'wica' },
  })
}

/** The sentence of a database whose address is well written and that does not take Wica in. */
export const wrongDatabase = (cause: unknown): string =>
  sentence('The database that WICA_DATABASE_URL names', cause)

/** What is wrong, as the text a wrong start prints. */
export const wrongStart = (problems: readonly string[]): string =>
  [
    `Wica cannot start: ${problems.length === 1 ? 'one thing is' : `${problems.length} things are`} wrong in its environment variables.`,
    ...problems.map((problem) => `- ${problem}`),
  ].join('\n')

/** The variables that look like Wica's and are not, which would otherwise do nothing in silence. */
export const unknownVariables = (env: Variables): readonly string[] =>
  Object.keys(env)
    .filter((name) => name.startsWith('WICA_') && !(name in VARIABLES))
    .toSorted()
