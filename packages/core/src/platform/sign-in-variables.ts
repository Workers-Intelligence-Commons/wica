// The variables that turn on ways to sign in, turned into the adapters they choose (ADR 0016, 0030).
// Each reader throws a `WrongVariable` whose message is a sentence for whoever starts Wica, and
// `variables.ts` gathers them all.

import {
  appleSignIn,
  githubSignIn,
  googleSignIn,
  microsoftSignIn,
  oidcSignIn,
} from '../auth/adapters/oauth-client/presets.ts'
import type { SignInMethod } from '../auth/port.ts'
import type { GroupRole, ScimOptions } from '../auth/scim.ts'
import { ROLES, type Role } from '../orgs/port.ts'

/** The environment variables Wica was started with. */
export type Variables = Readonly<Record<string, string | undefined>>

/** A variable that is wrong: which one, what is wrong, and what is accepted. */
export class WrongVariable extends Error {}

const value = (settings: Variables, name: string): string | null => {
  const found = settings[name]
  return found === undefined || found === '' ? null : found
}

const named = (found: readonly (readonly [string, string, string | null])[]) =>
  found
    .map(([, name]) => name)
    .join(', ')
    .replace(/, ([^,]+)$/u, ' and $1')

/**
 * The settings of a group, all set or all absent: the `required` ones and any of the `optional`
 * ones. A required one missing among others set stops the start.
 */
function group<R extends string, O extends string = never>(
  settings: Variables,
  required: Record<R, string>,
  optional: Record<O, string> = {} as Record<O, string>,
): (Record<R, string> & Partial<Record<O, string>>) | null {
  const pick = (names: Record<string, string>) =>
    Object.entries(names).map(([key, name]) => [key, name, value(settings, name)] as const)
  const needed = pick(required)
  const extra = pick(optional)
  if ([...needed, ...extra].every(([, , v]) => v === null)) return null
  const missing = needed.filter(([, , v]) => v === null)
  if (missing.length > 0) {
    const given = [...needed, ...extra].filter(([, , v]) => v !== null)
    throw new WrongVariable(
      `${named(missing)} ${missing.length > 1 ? 'are' : 'is'} missing, while ${named(given)} ${given.length > 1 ? 'are' : 'is'} set: these go together. Set ${named(needed)}, or none of them.`,
    )
  }
  return Object.fromEntries(
    [...needed, ...extra].filter(([, , v]) => v !== null).map(([key, , v]) => [key, v]),
  ) as Record<R, string> & Partial<Record<O, string>>
}

/**
 * The sign-in methods through an identity provider: Google, Microsoft, Apple, GitHub, and one
 * OpenID Connect provider such as a company's directory. Each turns on when its client is set. The
 * OpenID Connect provider gives organizations and roles when `WICA_OIDC_ORGS_CLAIM` names the
 * claim that lists them, with `WICA_OIDC_ROLES_CLAIM` for the roles (ADR 0030).
 */
export const signInReaders: readonly ((settings: Variables) => SignInMethod | null)[] = [
  (settings) => {
    const google = group(settings, {
      clientId: 'WICA_GOOGLE_CLIENT_ID',
      clientSecret: 'WICA_GOOGLE_CLIENT_SECRET',
    })
    return google && googleSignIn(google)
  },
  (settings) => {
    const microsoft = group(
      settings,
      {
        clientId: 'WICA_MICROSOFT_CLIENT_ID',
        clientSecret: 'WICA_MICROSOFT_CLIENT_SECRET',
      },
      { tenant: 'WICA_MICROSOFT_TENANT' },
    )
    return microsoft && microsoftSignIn(microsoft)
  },
  (settings) => {
    const github = group(settings, {
      clientId: 'WICA_GITHUB_CLIENT_ID',
      clientSecret: 'WICA_GITHUB_CLIENT_SECRET',
    })
    return github && githubSignIn(github)
  },
  (settings) => {
    const apple = group(settings, {
      clientId: 'WICA_APPLE_CLIENT_ID',
      teamId: 'WICA_APPLE_TEAM_ID',
      keyId: 'WICA_APPLE_KEY_ID',
      privateKey: 'WICA_APPLE_PRIVATE_KEY',
    })
    return apple && appleSignIn(apple)
  },
  (settings) => {
    const oidc = group(
      settings,
      {
        issuer: 'WICA_OIDC_ISSUER',
        clientId: 'WICA_OIDC_CLIENT_ID',
      },
      {
        clientSecret: 'WICA_OIDC_CLIENT_SECRET',
        label: 'WICA_OIDC_LABEL',
        orgsClaim: 'WICA_OIDC_ORGS_CLAIM',
        rolesClaim: 'WICA_OIDC_ROLES_CLAIM',
      },
    )
    if (oidc?.rolesClaim !== undefined && oidc.orgsClaim === undefined)
      throw new WrongVariable(
        'WICA_OIDC_ROLES_CLAIM is set without WICA_OIDC_ORGS_CLAIM, which names the claim that lists the organizations the roles are in. Set both, or remove WICA_OIDC_ROLES_CLAIM.',
      )
    return oidc && oidcSignIn({ id: 'oidc', ...oidc, label: oidc.label ?? 'Single sign-on' })
  },
]

/** Every sign-in method through an identity provider that the variables turn on. */
export const providerSignIns = (settings: Variables): SignInMethod[] =>
  signInReaders.flatMap((read) => read(settings) ?? [])

/**
 * SCIM provisioning, when its token and the method whose identities it provisions are set. With
 * `WICA_SCIM_GROUPS`, JSON such as `{ "Engineering": { "organization": "acme", "role": "member" } }`,
 * each group of the directory named there gives its members that role.
 */
export function scimSetting(settings: Variables): ScimOptions | null {
  const found = group(settings, { token: 'WICA_SCIM_TOKEN', method: 'WICA_SCIM_METHOD' })
  const raw = value(settings, 'WICA_SCIM_GROUPS')
  if (found === null) {
    if (raw !== null)
      throw new WrongVariable(
        'WICA_SCIM_GROUPS is set without WICA_SCIM_TOKEN and WICA_SCIM_METHOD, which turn on what it is for. Set all three, or remove WICA_SCIM_GROUPS.',
      )
    return null
  }
  return raw === null ? found : { ...found, groups: groupRoles(raw) }
}

/** A company's LDAP directory, through which people sign in (ADR 0030). */
export type LdapSettings = {
  readonly url: string
  readonly bindDn: string
  readonly bindPassword: string
  readonly baseDn: string
  /** The attribute a person's username is in; the directory adapter's default when absent. */
  readonly userAttribute?: string
  /** What the sign-in page calls it. */
  readonly label: string
}

/**
 * The LDAP sign-in, on when `WICA_LDAP_URL` is set with the account Wica binds as and the base
 * of the search. A part missing among the others stops the start.
 */
export function ldapSetting(settings: Variables): LdapSettings | null {
  const found = group(
    settings,
    {
      url: 'WICA_LDAP_URL',
      bindDn: 'WICA_LDAP_BIND_DN',
      bindPassword: 'WICA_LDAP_BIND_PASSWORD',
      baseDn: 'WICA_LDAP_BASE_DN',
    },
    { userAttribute: 'WICA_LDAP_USER_ATTRIBUTE', label: 'WICA_LDAP_LABEL' },
  )
  return found === null ? null : { ...found, label: found.label ?? 'Directory' }
}

/** A company's SAML identity provider, through which people sign in (ADR 0030). */
export type SamlSettings = {
  /** The identity provider's metadata, as XML. */
  readonly metadata: string
  /** What the sign-in page calls it. */
  readonly label: string
}

/** The SAML sign-in, on when `WICA_SAML_METADATA` holds the identity provider's metadata. */
export function samlSetting(settings: Variables): SamlSettings | null {
  const found = group(settings, { metadata: 'WICA_SAML_METADATA' }, { label: 'WICA_SAML_LABEL' })
  return found === null
    ? null
    : { metadata: found.metadata, label: found.label ?? 'Single sign-on' }
}

const ORGANIZATION_ID = /^[a-z0-9][a-z0-9-]{0,62}$/

const invalid = () =>
  new WrongVariable(
    `WICA_SCIM_GROUPS is not in the form Wica reads. Write JSON such as {"Engineering": {"organization": "acme", "role": "member"}}, with a role among ${ROLES.join(', ')}.`,
  )

function groupRoles(raw: string): Record<string, GroupRole> {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw invalid()
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw invalid()
  const roles: Record<string, GroupRole> = {}
  for (const [name, entry] of Object.entries(parsed)) {
    const { organization, role } = (entry ?? {}) as { organization?: unknown; role?: unknown }
    if (typeof organization !== 'string' || !ORGANIZATION_ID.test(organization)) throw invalid()
    if (!ROLES.includes(role as Role)) throw invalid()
    roles[name] = { organization, role: role as Role }
  }
  return roles
}
