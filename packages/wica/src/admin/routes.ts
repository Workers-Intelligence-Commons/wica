import {
  type AdminAccountView,
  type CandidateView,
  fixedFirstSegments,
  type MemberView,
  type SignUpView,
  type SpendingView,
} from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import { type Person, SIGN_UP_MODES, type SignUpMode } from '../auth/port.ts'
import {
  authenticated,
  type AuthorizedEnv,
  gate,
  isGuest,
  refuse,
  type Resource,
} from '../authz/port.ts'
import {
  type Member,
  type Organization,
  type OrgFailure,
  ROLES,
  type Role,
  ownerKey,
  setupTokenHash,
} from '../orgs/port.ts'
import {
  type Cap,
  parseCap,
  type QuotaFailure,
  type QuotaPath,
  type Spending,
} from '../quotas/port.ts'
import { ok, type Result } from '../result.ts'
import type { AdminOptions } from './port.ts'

type Env = AuthorizedEnv

const body = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const ID = /^[a-z0-9][a-z0-9-]{0,62}$/

/**
 * Whether `id` can name an organization: lowercase letters, digits and dashes, and none of the
 * first segments of the interface's fixed addresses, since a room's address starts with its
 * owner's id (ADR 0041).
 */
const isOrganizationId = (id: string) =>
  ID.test(id) && !(fixedFirstSegments as readonly string[]).includes(id)
const isRole = (value: unknown): value is Role => ROLES.includes(value as Role)
const EMAIL_MAX = 320
/** An address with one `@` between two parts without spaces, as forms check it. */
const EMAIL = /^[^\s@]+@[^\s@]+$/

/** The first day of the month that holds `at`, in UTC: usage limits count by month (ADR 0028). */
const monthOf = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1))

const spendingView = (spending: Spending | undefined): SpendingView => ({
  cap: spending?.cap ?? null,
  limit: spending?.limit ?? null,
  spent: spending?.used ?? 0,
})

const organizationView = (organization: Organization) => ({
  id: organization.id,
  name: organization.name,
  createdAt: organization.createdAt.toISOString(),
})

/** A member with the name of their account. */
const memberView = (member: Member, accounts: ReadonlyMap<string, Person>): MemberView => ({
  personId: member.personId,
  name: accounts.get(member.personId)?.name ?? '',
  role: member.role,
})

const INSTANCE: Resource = { kind: 'instance' }
const organization = (id: string): Resource => ({ kind: 'organization', id })

/** The refusal of a failure of the organizations' storage. */
const failed = (c: Context, failure: OrgFailure) => {
  switch (failure._tag) {
    case 'UnknownOrganization':
      return refuse(c, 'UnknownOrganization')
    case 'OrganizationExists':
      return refuse(c, 'OrganizationExists')
    case 'LastOwner':
      return refuse(c, 'LastOwner', 'Make someone else an owner first.')
    case 'LastAdministrator':
      return refuse(c, 'LastAdministrator', 'Make someone else an administrator first.')
    case 'StorageUnavailable':
      return refuse(c, 'StorageUnavailable')
  }
}

const done = (c: Context, result: Result<unknown, OrgFailure>) =>
  result.ok ? c.body(null, 204) : failed(c, result.failure)

/**
 * The administration routes, mounted under `/api/admin`. Each asks the authorization before it
 * acts: the instance's admins create organizations and name other admins, an organization's admins
 * and owners manage its members, and only its owners make or remove owners.
 */
export function adminRoutes(options: AdminOptions): Hono<Env> {
  const { authenticator, authorization, orgs, quotas, now, sessions, passwords, signUp } = options
  /**
   * The accounts: a guest is a person without an account yet (ADR 0040), so the lists of the
   * administration leave guests out.
   */
  const people = {
    ...options.people,
    list: async () => {
      const listed = await options.people.list()
      return listed.ok
        ? ({ ok: true, value: listed.value.filter((person) => !isGuest(person.id)) } as const)
        : listed
    },
  }
  /** Every account, by id, for the names of members and limits. */
  const everyone = async (): Promise<ReadonlyMap<string, Person> | null> => {
    const listed = await people.list()
    return listed.ok ? new Map(listed.value.map((person) => [person.id, person])) : null
  }
  const app = new Hono<Env>()
  app.use(authenticated(authenticator))
  const { deny, denyOwn } = gate(authorization, orgs)
  /** Sets the cap at `path`, answering with the quotas' refusal of an invalid one. */
  const setCap = async (c: Context, path: QuotaPath) => {
    const cap = readCapBody(await body(c))
    if (cap === undefined) return refuse(c, 'InvalidRequest')
    const set = await quotas.setCap(path, cap)
    if (set.ok) return c.body(null, 204)
    return capRefusal(c, set.failure)
  }

  // Organizations.
  app.get('/organizations', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    const list = await orgs.organizations()
    if (!list.ok) return failed(c, list.failure)
    return c.json({ organizations: list.value.map(organizationView) })
  })
  app.post('/organizations', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    const given = await body(c)
    if (!isRecord(given) || typeof given.id !== 'string' || !isOrganizationId(given.id)) {
      return refuse(
        c,
        'InvalidRequest',
        'An organization needs an id of lowercase letters, digits and dashes, other than a word the addresses of Wica use, such as settings.',
      )
    }
    const name = typeof given.name === 'string' ? given.name.trim() : ''
    if (name === '' || name.length > 100) return refuse(c, 'InvalidRequest')
    if (given.owner !== undefined && typeof given.owner !== 'string')
      return refuse(c, 'InvalidRequest')
    // An organization starts with an owner, by default the admin who created it.
    const { principal } = c.var
    const owner: string | null = (given.owner as string | undefined) ?? principal.personId
    let created = await orgs.createOrganization({ id: given.id, name, createdAt: now() })
    if (!created.ok && created.failure._tag === 'OrganizationExists' && owner !== null) {
      // The same request sent again after its owner could not be written finishes it: an
      // organization without a member is one whose creation stopped half way.
      const members = await orgs.members(given.id)
      if (!members.ok) return failed(c, members.failure)
      const found = await orgs.organization(given.id)
      if (!found.ok) return failed(c, found.failure)
      if (members.value.length === 0 && found.value !== null) created = ok(found.value)
    }
    if (!created.ok) return failed(c, created.failure)
    if (owner !== null) {
      // A failure here leaves the organization without a member; sending the request again
      // finishes it.
      const set = await orgs.setMember(given.id, { personId: owner, role: 'owner' })
      if (!set.ok) return failed(c, set.failure)
    }
    return c.json(organizationView(created.value), 201)
  })
  app.get('/organizations/:org', async (c) => {
    const id = c.req.param('org')
    const refused = await deny(c, 'organization.see', organization(id))
    if (refused) return refused
    const found = await orgs.organization(id)
    if (!found.ok) return failed(c, found.failure)
    if (found.value === null) return refuse(c, 'UnknownOrganization')
    const members = await orgs.members(id)
    if (!members.ok) return failed(c, members.failure)
    const accounts = await everyone()
    if (accounts === null) return refuse(c, 'StorageUnavailable')
    return c.json({
      ...organizationView(found.value),
      members: members.value.map((member) => memberView(member, accounts)),
    })
  })
  // The accounts an organization's admins may add: everyone on this Wica not in it yet, by name.
  app.get('/organizations/:org/candidates', async (c) => {
    const id = c.req.param('org')
    const refused = await deny(c, 'organization.administer', organization(id))
    if (refused) return refused
    const members = await orgs.members(id)
    if (!members.ok) return failed(c, members.failure)
    const listed = await people.list()
    if (!listed.ok) return refuse(c, 'StorageUnavailable')
    const inside = new Set(members.value.map((member) => member.personId))
    const candidates: CandidateView[] = listed.value
      .filter((person) => !inside.has(person.id) && person.deactivatedAt === null)
      .map((person) => ({ id: person.id, name: person.name }))
    return c.json({ candidates })
  })

  // Members and their roles.
  /**
   * `null` when the principal may change the member `personId` to `role`, or remove them with
   * `null`: owners alone touch an owner.
   */
  const mayChange = async (c: Context<Env>, id: string, personId: string, role: Role | null) => {
    const refused = await deny(c, 'organization.administer', organization(id))
    if (refused) return refused
    const members = await orgs.members(id)
    if (!members.ok) return failed(c, members.failure)
    const current = members.value.find((m: Member) => m.personId === personId)?.role
    if (role === 'owner' || current === 'owner') {
      const notOwner = await deny(c, 'organization.own', organization(id))
      if (notOwner) return notOwner
    }
    // The store refuses to take away the last owner, `LastOwner`.
    return null
  }
  app.put('/organizations/:org/members/:person', async (c) => {
    const id = c.req.param('org')
    const personId = c.req.param('person')
    const given = await body(c)
    const role = isRecord(given) ? given.role : undefined
    const refused = await mayChange(c, id, personId, isRole(role) ? role : null)
    if (refused) return refused
    if (!isRole(role)) return refuse(c, 'InvalidRequest', `A role is one of ${ROLES.join(', ')}.`)
    return done(c, await orgs.setMember(id, { personId, role }))
  })
  // Adds the person who signs in with an email address, as an organization's admins know them.
  app.post('/organizations/:org/members', async (c) => {
    const id = c.req.param('org')
    const given = await body(c)
    const email = isRecord(given) && typeof given.email === 'string' ? given.email.trim() : ''
    const role = isRecord(given) ? given.role : undefined
    const administer = await deny(c, 'organization.administer', organization(id))
    if (administer) return administer
    if (email === '' || email.length > EMAIL_MAX || !email.includes('@'))
      return refuse(c, 'InvalidRequest', 'Give the email address the person signs in with.')
    if (!isRole(role)) return refuse(c, 'InvalidRequest', `A role is one of ${ROLES.join(', ')}.`)
    const found = await people.byEmail(email)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    const accounts = await everyone()
    if (accounts === null) return refuse(c, 'StorageUnavailable')
    const active = found.value.filter((personId) => accounts.get(personId)?.deactivatedAt === null)
    const [personId, other] = active
    if (personId === undefined) return refuse(c, 'UnknownPerson')
    if (other !== undefined) return refuse(c, 'AmbiguousEmail')
    const refused = await mayChange(c, id, personId, role)
    if (refused) return refused
    const set = await orgs.setMember(id, { personId, role })
    if (!set.ok) return failed(c, set.failure)
    return c.json(memberView({ personId, role }, accounts), 201)
  })
  // A member leaves on their own; the last owner stays until someone else owns it.
  app.delete('/organizations/:org/membership', async (c) => {
    const id = c.req.param('org')
    const { principal } = c.var
    if (principal.kind !== 'person') return refuse(c, 'Forbidden')
    const refused = await deny(c, 'organization.see', organization(id))
    if (refused) return refused
    const members = await orgs.members(id)
    if (!members.ok) return failed(c, members.failure)
    if (!members.value.some((member) => member.personId === principal.personId))
      return refuse(c, 'NotAMember')
    return done(c, await orgs.removeMember(id, principal.personId))
  })
  app.delete('/organizations/:org/members/:person', async (c) => {
    const id = c.req.param('org')
    const personId = c.req.param('person')
    const refused = await mayChange(c, id, personId, null)
    if (refused) return refused
    return done(c, await orgs.removeMember(id, personId))
  })

  // Caps above the agent (ADR 0005): the instance, an organization, a member, a person.
  app.put('/instance/cap', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    return refused ?? setCap(c, [])
  })
  app.put('/organizations/:org/cap', async (c) => {
    const id = c.req.param('org')
    const refused = await deny(c, 'quota.set', organization(id))
    return refused ?? setCap(c, [`organization:${id}`])
  })
  app.put('/organizations/:org/members/:person/cap', async (c) => {
    const id = c.req.param('org')
    const refused = await deny(c, 'quota.set', organization(id))
    return refused ?? setCap(c, [`organization:${id}`, `person:${c.req.param('person')}`])
  })
  app.put('/people/:person/cap', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    return refused ?? setCap(c, [`person:${c.req.param('person')}`])
  })

  // What each level may spend this month and spent so far (ADR 0005, 0028).
  app.get('/instance/limits', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    const listed = await people.list()
    if (!listed.ok) return refuse(c, 'StorageUnavailable')
    const at = now()
    const read = await quotas.spending(
      [[], ...listed.value.map((person) => [`person:${person.id}`])],
      at,
    )
    if (!read.ok) return capRefusal(c, read.failure)
    const [instance, ...each] = read.value
    return c.json({
      since: monthOf(at).toISOString(),
      instance: spendingView(instance),
      people: listed.value.map((person, i) => ({
        personId: person.id,
        name: person.name,
        ...spendingView(each[i]),
      })),
    })
  })
  app.get('/organizations/:org/limits', async (c) => {
    const id = c.req.param('org')
    const refused = await deny(c, 'quota.set', organization(id))
    if (refused) return refused
    const members = await orgs.members(id)
    if (!members.ok) return failed(c, members.failure)
    const accounts = await everyone()
    if (accounts === null) return refuse(c, 'StorageUnavailable')
    const at = now()
    const node = `organization:${id}`
    const read = await quotas.spending(
      [[node], ...members.value.map((member) => [node, `person:${member.personId}`])],
      at,
    )
    if (!read.ok) return capRefusal(c, read.failure)
    const [whole, ...each] = read.value
    return c.json({
      since: monthOf(at).toISOString(),
      organization: spendingView(whole),
      members: members.value.map((member, i) => ({
        personId: member.personId,
        name: accounts.get(member.personId)?.name ?? '',
        ...spendingView(each[i]),
      })),
    })
  })

  // The instance's administrators, which the storage alone holds (ADR 0040).
  app.get('/instance/admins', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    const admins = await orgs.instanceAdmins()
    return admins.ok ? c.json({ admins: admins.value }) : failed(c, admins.failure)
  })
  app.put('/instance/admins/:person', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    const person = c.req.param('person')
    if (isGuest(person)) return refuse(c, 'InvalidRequest', 'A guest has no account yet.')
    return done(c, await orgs.setInstanceAdmin(person, true))
  })
  // The store refuses, at once, to take away the last administrator: `LastAdministrator`.
  app.delete('/instance/admins/:person', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    return done(c, await orgs.setInstanceAdmin(c.req.param('person'), false))
  })

  // The setup token, which the server printed in its log while the instance had no administrator,
  // makes the signed-in person its first administrator, once (ADR 0040).
  app.post('/setup', async (c) => {
    const refused = await denyOwn(c, 'settings.manage')
    if (refused) return refused
    if (c.var.principal.kind !== 'person' || isGuest(c.var.person))
      return refuse(c, 'Forbidden', 'Create your account first.')
    const given = await body(c)
    const token = isRecord(given) && typeof given.token === 'string' ? given.token.trim() : ''
    if (token === '' || token.length > 200) return refuse(c, 'InvalidRequest')
    const used = await orgs.useSetupToken(await setupTokenHash(token), c.var.person, now())
    if (!used.ok) return failed(c, used.failure)
    return used.value
      ? c.body(null, 204)
      : refuse(c, 'InvalidSetupToken', 'This setup token is not valid, or it was used already.')
  })

  // The rules on tool calls of the instance and of each organization (ADR 0040): each level is set
  // by whoever administers it, and can only make the levels below stricter.
  const levelRules = (
    path: string,
    level: (c: Context<Env>) => { readonly level: string; readonly resource: Resource },
    see: 'instance.administer' | 'organization.see',
    set: 'instance.administer' | 'organization.administer',
  ) => {
    app.get(path, async (c) => {
      const at = level(c)
      const refused = await deny(c, see, at.resource)
      if (refused) return refused
      const found = await options.rules.rules(at.level)
      return found.ok ? c.json({ rules: found.value }) : refuse(c, 'StorageUnavailable')
    })
    app.put(path, async (c) => {
      const at = level(c)
      const refused = await deny(c, set, at.resource)
      if (refused) return refused
      const rules = options.readRules(await body(c))
      if (rules === null) return refuse(c, 'InvalidRequest')
      const saved = await options.rules.setRules(at.level, rules, now())
      return saved.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
    })
  }
  levelRules(
    '/instance/permissions',
    () => ({ level: ownerKey({ kind: 'instance' }), resource: INSTANCE }),
    'instance.administer',
    'instance.administer',
  )
  levelRules(
    '/organizations/:org/permissions',
    (c) => {
      const id = c.req.param('org') ?? ''
      return {
        level: ownerKey({ kind: 'organization', organizationId: id }),
        resource: organization(id),
      }
    },
    'organization.see',
    'organization.administer',
  )

  // Who may create an account, and the invited addresses (ADR 0036).
  app.get('/sign-up', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    const [mode, invitations] = await Promise.all([signUp.mode(), signUp.invitations()])
    if (!mode.ok || !invitations.ok) return refuse(c, 'StorageUnavailable')
    return c.json({
      mode: mode.value,
      invitations: invitations.value.map((invitation) => ({
        email: invitation.email,
        invitedBy: invitation.invitedBy,
        invitedAt: invitation.invitedAt.toISOString(),
      })),
    } satisfies SignUpView)
  })
  app.put('/sign-up', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    const given = await body(c)
    const mode = isRecord(given) ? given.mode : undefined
    if (!SIGN_UP_MODES.includes(mode as SignUpMode))
      return refuse(c, 'InvalidRequest', `The mode is one of ${SIGN_UP_MODES.join(', ')}.`)
    const set = await signUp.setMode(mode as SignUpMode, now())
    return set.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
  })
  app.post('/sign-up/invitations', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    if (c.var.principal.kind !== 'person') return refuse(c, 'Forbidden')
    const given = await body(c)
    const email = isRecord(given) && typeof given.email === 'string' ? given.email.trim() : ''
    if (!EMAIL.test(email) || email.length > EMAIL_MAX)
      return refuse(c, 'InvalidRequest', 'Give an email address, such as ada@example.com.')
    const invited = await signUp.invite({
      email,
      invitedBy: c.var.principal.personId,
      invitedAt: now(),
    })
    return invited.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
  })
  app.delete('/sign-up/invitations/:email', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    const withdrawn = await signUp.withdraw(c.req.param('email'))
    return withdrawn.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
  })

  // The accounts of the instance, for its admins.
  app.get('/accounts', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    const listed = await people.list()
    if (!listed.ok) return refuse(c, 'StorageUnavailable')
    const accounts: AdminAccountView[] = []
    const admins = await orgs.instanceAdmins()
    if (!admins.ok) return failed(c, admins.failure)
    for (const person of listed.value) {
      const identities = await people.identities(person.id)
      if (!identities.ok) return refuse(c, 'StorageUnavailable')
      accounts.push({
        id: person.id,
        name: person.name,
        createdAt: person.createdAt.toISOString(),
        deactivatedAt: person.deactivatedAt?.toISOString() ?? null,
        administrator: admins.value.includes(person.id),
        signIn: [...new Set(identities.value.map((identity) => identity.provider))],
        passwordReset:
          passwords !== undefined &&
          identities.value.some((identity) => identity.provider === passwords.id),
      })
    }
    return c.json({ accounts })
  })
  // An administrator deletes an account and everything it holds (ADR 0027), and sees none of it.
  app.delete('/accounts/:person', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    if (!options.erasure) return refuse(c, 'NotOffered')
    const erased = await options.erasure.eraseAccount(c.req.param('person'))
    if (erased.ok) return c.body(null, 204)
    switch (erased.failure._tag) {
      case 'LastOwner':
        return refuse(c, 'LastOwner', 'This account is the only owner of an organization.')
      case 'LastAdministrator':
        return refuse(c, 'LastAdministrator', 'This account is the only administrator.')
      default:
        return refuse(c, 'StorageUnavailable')
    }
  })
  // An instance that sends no email has no link to choose a new password: an admin sets one.
  app.post('/accounts/:person/password', async (c) => {
    const refused = await deny(c, 'instance.administer', INSTANCE)
    if (refused) return refused
    if (!passwords?.setPassword)
      return refuse(c, 'NotOffered', 'People choose a new password from a link sent by email.')
    const given = await body(c)
    const password = isRecord(given) ? given.password : undefined
    if (typeof password !== 'string') return refuse(c, 'InvalidRequest')
    const personId = c.req.param('person')
    const identities = await people.identities(personId)
    if (!identities.ok) return refuse(c, 'StorageUnavailable')
    const identity = identities.value.find((it) => it.provider === passwords.id)
    if (!identity) return refuse(c, 'NotOffered', 'This account signs in without a password.')
    const set = await passwords.setPassword(identity.subject, password)
    if (!set.ok)
      return set.failure._tag === 'InvalidPassword'
        ? refuse(
            c,
            'InvalidRequest',
            `A password has ${set.failure.min} to ${set.failure.max} characters.`,
          )
        : refuse(c, 'StorageUnavailable')
    if (!set.value) return refuse(c, 'NotOffered', 'This account signs in without a password.')
    // Whoever signed in with the old password is signed out.
    const closed = await sessions.closeAll(personId)
    return closed.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
  })

  return app
}

/** The cap of a body `{ cap }`: a cap, `null` to remove it, or `undefined` when malformed. */
function readCapBody(value: unknown): Cap | null | undefined {
  if (!isRecord(value)) return undefined
  if (value.cap === null) return null
  return parseCap(value.cap) ?? undefined
}

function capRefusal(c: Context, failure: QuotaFailure) {
  switch (failure._tag) {
    case 'StorageUnavailable':
      return refuse(c, 'StorageUnavailable')
    default:
      return refuse(c, 'InvalidLimit', failure._tag)
  }
}
