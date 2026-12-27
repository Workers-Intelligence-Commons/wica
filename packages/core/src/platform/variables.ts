// The environment variables of a Wica that several people reach, all of them (ADR 0080): what it
// needs to run, to know its address, to find its database and to let people in. Everything else is
// a setting an administrator changes on the screen. They are read once, as Wica starts, and all that
// is wrong is told at once.

import { Config, ConfigProvider, Effect, Result as Outcome, Schema } from 'effect'
import { fail, ok, type Result } from '../result.ts'
import { environmentMasterKey } from '../secrets/adapters/environment/master-key.ts'
import type { MasterKey } from '../secrets/port.ts'
import { sentence } from '../told.ts'
import {
  ldapSetting,
  samlSetting,
  scimSetting,
  signInReaders,
  type Variables,
  WrongVariable,
} from './sign-in-variables.ts'

export type { Variables }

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
  WICA_ACCOUNTS_SECRET:
    "Turns on Wica's own accounts, with email and password: a random text of at least 32 characters, which signs their sessions.",
  WICA_GOOGLE_CLIENT_ID: 'Sign-in with Google: the client registered with it.',
  WICA_GOOGLE_CLIENT_SECRET: 'Sign-in with Google: the secret of that client.',
  WICA_MICROSOFT_CLIENT_ID: 'Sign-in with Microsoft: the client registered with it.',
  WICA_MICROSOFT_CLIENT_SECRET: 'Sign-in with Microsoft: the secret of that client.',
  WICA_MICROSOFT_TENANT: 'Sign-in with Microsoft: the one directory that may sign in.',
  WICA_GITHUB_CLIENT_ID: 'Sign-in with GitHub: the client registered with it.',
  WICA_GITHUB_CLIENT_SECRET: 'Sign-in with GitHub: the secret of that client.',
  WICA_APPLE_CLIENT_ID: 'Sign-in with Apple: the service registered with it.',
  WICA_APPLE_TEAM_ID: 'Sign-in with Apple: the team of the developer account.',
  WICA_APPLE_KEY_ID: 'Sign-in with Apple: the identifier of the key.',
  WICA_APPLE_PRIVATE_KEY: 'Sign-in with Apple: the private key.',
  WICA_OIDC_ISSUER: "Sign-in with a company's OpenID Connect provider: its address.",
  WICA_OIDC_CLIENT_ID: "Sign-in with a company's OpenID Connect provider: the client.",
  WICA_OIDC_CLIENT_SECRET: "Sign-in with a company's OpenID Connect provider: its secret.",
  WICA_OIDC_LABEL: "Sign-in with a company's OpenID Connect provider: its name on the button.",
  WICA_OIDC_ORGS_CLAIM: 'The claim that lists the organizations of the person who signs in.',
  WICA_OIDC_ROLES_CLAIM: 'The claim that lists their roles in those organizations.',
  WICA_LDAP_URL: "Sign-in with a company's LDAP directory: its address.",
  WICA_LDAP_BIND_DN: "Sign-in with a company's LDAP directory: the account that searches it.",
  WICA_LDAP_BIND_PASSWORD: "Sign-in with a company's LDAP directory: the password of that account.",
  WICA_LDAP_BASE_DN: "Sign-in with a company's LDAP directory: where people are searched.",
  WICA_LDAP_USER_ATTRIBUTE: 'The attribute of the directory that holds the username.',
  WICA_LDAP_LABEL: "Sign-in with a company's LDAP directory: its name on the button.",
  WICA_SAML_METADATA: "Sign-in with a company's SAML provider: its metadata, in XML.",
  WICA_SAML_LABEL: "Sign-in with a company's SAML provider: its name on the button.",
  WICA_SCIM_TOKEN: 'Lets a directory create and remove accounts (SCIM): the token it sends.',
  WICA_SCIM_METHOD: 'SCIM: the way to sign in that its people use: oidc, ldap or saml.',
  WICA_SCIM_GROUPS: 'SCIM: the role each group of the directory gives, as JSON.',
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
    name: 'WICA_ACCOUNTS_SECRET',
    schema: checked((value) => value.length >= 32),
    accepted:
      'at least 32 random characters, which the command "openssl rand -hex 32" makes, or remove it to turn off the accounts with an email and a password',
    needed: false,
  },
]

/** The ways to sign in, each by a variable it does not go without. */
const WAYS_IN: readonly VariableName[] = [
  'WICA_ACCOUNTS_SECRET',
  'WICA_GOOGLE_CLIENT_ID',
  'WICA_MICROSOFT_CLIENT_ID',
  'WICA_GITHUB_CLIENT_ID',
  'WICA_APPLE_CLIENT_ID',
  'WICA_OIDC_ISSUER',
  'WICA_LDAP_URL',
  'WICA_SAML_METADATA',
]
const NO_WAY_IN =
  'WICA_ACCOUNTS_SECRET is not set, and no other way to sign in is, so nobody could come in. Give at least 32 random characters, which the command "openssl rand -hex 32" makes, or set the variables of another way to sign in, such as WICA_GOOGLE_CLIENT_ID and WICA_GOOGLE_CLIENT_SECRET.'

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
  const asked = rules(platform).filter((rule) => rule.needed || rule.name in given)
  const signIns = [...signInReaders, scimSetting, ldapSetting, samlSetting].map((read) =>
    Effect.try({
      try: () => void read(given),
      catch: (cause) => {
        if (cause instanceof WrongVariable) return cause.message
        throw cause
      },
    }),
  )
  const checks = [
    ...asked.map((rule) =>
      Config.schema(rule.schema, rule.name)
        .parse(provider)
        .pipe(
          Effect.asVoid,
          Effect.mapError(() => wrong(rule, rule.name in given)),
        ),
    ),
    ...signIns,
    WAYS_IN.some((name) => name in given) ? Effect.void : Effect.fail(NO_WAY_IN),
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
