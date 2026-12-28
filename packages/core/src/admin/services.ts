// The administration of Wica as services (ADR 0020, 0056): the instance's administrators create
// organizations and name other administrators, an organization's admins and owners manage its
// members, and only its owners make or remove owners. A role and a rule on tool calls are
// permissions, which an agent only proposes.

import {
  type AdminAccountView,
  type CandidateView,
  type InstanceAdminsView,
  type MemberView,
  type OwnSpendingView,
  type SignInLinkView,
  type SignUpView,
  type SpendingView,
} from '@workers-intelligence-commons/wica-client/api'
import { basisOf, isInterface, type Person, SIGN_UP_MODES, type SignUpMode } from '../auth/port.ts'
import { type Action, type Principal, type Resource, rightsOf } from '../authz/port.ts'
import {
  isOrganizationId,
  type Member,
  type Organization,
  type OrgFailure,
  ROLES,
  type Role,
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
import {
  idOf,
  type Input,
  NOTHING,
  object,
  oneOf,
  quotedAmong,
  quoted,
  Refusal,
  type Service,
  type ServiceCall,
  text,
  UNTIL_INPUT,
  untilOf,
  WithSecret,
} from '../services/port.ts'
import type { AdminOptions } from './port.ts'

const isRole = (value: unknown): value is Role => ROLES.includes(value as Role)
const EMAIL_MAX = 320
/** An address with one `@` between two parts without spaces, as forms check it. */
const EMAIL = /^[^\s@]+@[^\s@]+$/

/** What each way to sign up lets in, as the administrator reads it before they accept it. */
const SIGN_UP_SAID: Readonly<Record<SignUpMode, string>> = {
  open: 'Let anyone create an account on this Wica.',
  invitation: 'Let only the people an administrator invited create an account on this Wica.',
}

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
const has = (all: readonly Person[], id: string) => all.some((it) => it.id === id)

const memberView = (member: Member, accounts: ReadonlyMap<string, Person>): MemberView => ({
  personId: member.personId,
  name: accounts.get(member.personId)?.name ?? '',
  role: member.role,
  until: member.until?.toISOString() ?? null,
})

const INSTANCE: Resource = { kind: 'instance' }
const organization = (id: string): Resource => ({ kind: 'organization', id })

const ORGANIZATION_ID = text('The id of the organization.')
const PERSON_ID = text('The id of the person.')
const ROLE = oneOf(ROLES, 'Their role in the organization.')
const WHICH_ROLE = `A role is one of ${ROLES.join(', ')}.`

/** The refusal of a failure of the organizations' storage. */
const failed = (failure: OrgFailure): Refusal =>
  failure._tag === 'LastOwner'
    ? new Refusal('LastOwner', 'Make someone else an owner first.')
    : failure._tag === 'LastAdministrator'
      ? new Refusal('LastAdministrator', 'Make someone else an administrator first.')
      : new Refusal(failure._tag)

const done = (result: Result<unknown, OrgFailure>) => (result.ok ? null : failed(result.failure))

/** A cap, `null` to remove it, or `undefined` when malformed. */
const readCap = (value: unknown): Cap | null | undefined =>
  value === null ? null : (parseCap(value) ?? undefined)

const capRefusal = (failure: QuotaFailure) =>
  failure._tag === 'StorageUnavailable'
    ? new Refusal('StorageUnavailable')
    : new Refusal('InvalidLimit', failure._tag)

export function adminServices(options: AdminOptions): readonly Service[] {
  const { orgs, quotas, now, signIn, signUp } = options
  const { deny } = rightsOf(options.authorization, orgs)
  const { people } = options
  /** Every account, by id, for the names of members and limits. */
  const everyone = async (): Promise<ReadonlyMap<string, Person> | null> => {
    const listed = await people.list()
    return listed.ok ? new Map(listed.value.map((person) => [person.id, person])) : null
  }

  // The rights of this module are asked on what each call names.
  const administers = ({ principal }: ServiceCall) =>
    deny(principal, 'instance.administer', INSTANCE)
  const inOrganization =
    (action: Action) =>
    ({ principal }: ServiceCall, input: Input) =>
      deny(principal, action, organization(idOf(input.organization)))
  const sees = inOrganization('organization.see')
  const runs = inOrganization('organization.administer')
  const limits = inOrganization('quota.set')
  const setsLimit = (call: ServiceCall, input: Input) =>
    input.organization === undefined ? administers(call) : limits(call, input)

  /**
   * `null` when the principal may change the member `personId` to `role`, or remove them with
   * `null`: owners alone touch an owner. The store refuses to take away the last one.
   */
  const touchesOwner = async (
    principal: Principal,
    id: string,
    personId: string,
    role: Role | null,
  ) => {
    const [members, lasting] = await Promise.all([orgs.members(id), orgs.lastingRole(id, personId)])
    if (!members.ok) return failed(members.failure)
    if (!lasting.ok) return failed(lasting.failure)
    // An owner whose role is set aside for a while is still one, whom only owners touch.
    const current = members.value.find((m: Member) => m.personId === personId)?.role
    return [role, current, lasting.value].includes('owner')
      ? deny(principal, 'organization.own', organization(id))
      : null
  }

  /** Gives `personId` a role in an organization, or takes it away with `null`, for good or not. */
  const changeRole = async (
    principal: Principal,
    id: string,
    personId: string,
    role: Role | null,
    input: Input,
  ): Promise<Refusal | null> => {
    const until = untilOf(input, now())
    if (until instanceof Refusal) return until
    const refused = await touchesOwner(principal, id, personId, role)
    if (refused) return refused
    // The store keeps an owner at every moment to come.
    if (until !== null)
      return done(await orgs.setTemporaryRole({ organizationId: id, personId, role, until }))
    return done(
      await (role === null
        ? orgs.removeMember(id, personId)
        : orgs.setMember(id, { personId, role })),
    )
  }

  /** Makes a person an administrator of this Wica or no longer one, for good or not. */
  const changeAdministrator = async (
    personId: string,
    administrator: boolean,
    input: Input,
  ): Promise<Refusal | null> => {
    const guest = await options.authorization.isGuest(personId)
    if (!guest.ok) return new Refusal('StorageUnavailable')
    if (guest.value) return new Refusal('InvalidRequest', 'A guest has no account yet.')
    const until = untilOf(input, now())
    if (until instanceof Refusal) return until
    // The store keeps an administrator at every moment to come.
    return done(
      await (until === null
        ? orgs.setInstanceAdmin(personId, administrator)
        : orgs.setTemporaryRole({ organizationId: null, personId, administrator, until })),
    )
  }

  /** The names a proposal says, in quotes: an agent gives ids, which nobody reads. */
  const personNamed = async (personId: string): Promise<string | Refusal> => {
    const accounts = await everyone()
    if (accounts === null) return new Refusal('StorageUnavailable')
    const person = accounts.get(personId)
    return person === undefined
      ? new Refusal('UnknownPerson')
      : quotedAmong(person, accounts.values())
  }
  const organizationNamed = async (id: string): Promise<string | Refusal> => {
    const listed = await orgs.organizations()
    if (!listed.ok) return failed(listed.failure)
    const found = listed.value.find((it) => it.id === id)
    return found === undefined
      ? new Refusal('UnknownOrganization')
      : quotedAmong(found, listed.value)
  }
  /** What a change of role would do, once the person who reads it may make it. */
  const roleSaid = async (
    { principal }: ServiceCall,
    input: Input,
    personId: string,
    role: Role | null,
  ): Promise<string | Refusal> => {
    const id = idOf(input.organization)
    const refused = await touchesOwner(principal, id, personId, role)
    if (refused) return refused
    const [who, where] = [await personNamed(personId), await organizationNamed(id)]
    if (who instanceof Refusal) return who
    if (where instanceof Refusal) return where
    return role === null
      ? `Remove ${who} from ${where}.`
      : `Give ${who} the role of ${role} in ${where}.`
  }
  const administratorSaid =
    (administrator: boolean) => async (_call: ServiceCall, input: Input) => {
      const who = await personNamed(idOf(input.person))
      if (who instanceof Refusal) return who
      return administrator
        ? `Make ${who} an administrator of this Wica, who manages everyone's accounts, limits and rules.`
        : `Make ${who} no longer an administrator of this Wica.`
    }
  /**
   * Whether an admin gives people links by hand: always when Wica lets people in itself. Someone
   * with no confirmed address gets none by email, and an email may not leave.
   */
  const givesLinks = () => signIn?.view().way === 'wica'
  /** The account whose confirmed address it is, or why there is none to name. */
  const personOfEmail = async (value: unknown): Promise<string | Refusal> => {
    const email = typeof value === 'string' ? value.trim() : ''
    if (email === '' || email.length > EMAIL_MAX || !email.includes('@'))
      return new Refusal('InvalidRequest', 'Give the email address of the person.')
    const found = await people.byEmail(email)
    if (!found.ok) return new Refusal('StorageUnavailable')
    if (found.value === null) return new Refusal('UnknownPerson')
    const accounts = await everyone()
    if (accounts === null) return new Refusal('StorageUnavailable')
    return accounts.get(found.value)?.deactivatedAt === null
      ? found.value
      : new Refusal('UnknownPerson')
  }

  return [
    {
      name: 'list_all_organizations',
      kind: 'read',
      administers: true,
      right: administers,
      description: 'For an administrator of this Wica: list every organization on it.',
      input: NOTHING,
      async run() {
        const list = await orgs.organizations()
        if (!list.ok) return failed(list.failure)
        return { organizations: list.value.map(organizationView) }
      },
    },
    {
      name: 'create_organization',
      kind: 'change',
      administers: true,
      right: administers,
      description:
        'For an administrator of this Wica: create an organization, owned by the person. Others join it as members.',
      input: object(
        {
          id: text('Its id: lowercase letters, digits and dashes. Its addresses start with it.'),
          name: text('Its name.'),
          owner: text('The id of the person who owns it; the caller when left out.'),
        },
        ['id', 'name'],
      ),
      async run({ principal, person }, input) {
        if (typeof input.id !== 'string' || !isOrganizationId(input.id)) {
          return new Refusal(
            'InvalidRequest',
            'An organization needs an id of lowercase letters, digits and dashes, other than a word the addresses of Wica use, such as settings.',
          )
        }
        const name = typeof input.name === 'string' ? input.name.trim() : ''
        if (name === '' || name.length > 100) return new Refusal('InvalidRequest')
        if (input.owner !== undefined && typeof input.owner !== 'string')
          return new Refusal('InvalidRequest')
        // An organization starts with an owner, by default the admin who created it.
        const owner: string = (input.owner as string | undefined) ?? person
        if (owner !== person && !isInterface(principal))
          return new Refusal(
            'Forbidden',
            'Create it for the person, then propose to make someone else its owner.',
          )
        let created = await orgs.createOrganization({ id: input.id, name, createdAt: now() })
        if (!created.ok && created.failure._tag === 'OrganizationExists') {
          // The same request sent again after its owner could not be written finishes it: an
          // organization without a member is one whose creation stopped half way.
          const members = await orgs.members(input.id)
          if (!members.ok) return failed(members.failure)
          const found = await orgs.organization(input.id)
          if (!found.ok) return failed(found.failure)
          if (members.value.length === 0 && found.value !== null) created = ok(found.value)
        }
        if (!created.ok) return failed(created.failure)
        // A failure here leaves the organization without a member; sending the request again
        // finishes it.
        const set = await orgs.setMember(input.id, { personId: owner, role: 'owner' })
        if (!set.ok) return failed(set.failure)
        return organizationView(created.value)
      },
    },
    {
      name: 'read_organization',
      kind: 'read',
      right: sees,
      description:
        'Read an organization of the person: its name, and its members with their roles.',
      input: object({ organization: ORGANIZATION_ID }, ['organization']),
      async run(_call, input) {
        const id = idOf(input.organization)
        const found = await orgs.organization(id)
        if (!found.ok) return failed(found.failure)
        if (found.value === null) return new Refusal('UnknownOrganization')
        const [members, aside] = await Promise.all([orgs.members(id), orgs.setAside(id)])
        if (!members.ok) return failed(members.failure)
        if (!aside.ok) return failed(aside.failure)
        const accounts = await everyone()
        if (accounts === null) return new Refusal('StorageUnavailable')
        return {
          ...organizationView(found.value),
          members: members.value.map((member) => memberView(member, accounts)),
          setAside: aside.value.map(({ personId, until }) => ({
            personId,
            name: accounts.get(personId)?.name ?? '',
            until: until.toISOString(),
          })),
        }
      },
    },
    {
      name: 'list_candidates',
      kind: 'read',
      administers: true,
      right: runs,
      description:
        'For an admin of an organization: list the people of this Wica who could join it.',
      input: object({ organization: ORGANIZATION_ID }, ['organization']),
      async run(_call, input) {
        const id = idOf(input.organization)
        const members = await orgs.members(id)
        if (!members.ok) return failed(members.failure)
        const listed = await people.list()
        if (!listed.ok) return new Refusal('StorageUnavailable')
        const inside = new Set(members.value.map((member) => member.personId))
        const candidates: CandidateView[] = listed.value
          .filter((person) => !inside.has(person.id) && person.deactivatedAt === null)
          .map((person) => ({ id: person.id, name: person.name }))
        return { candidates }
      },
    },
    {
      name: 'set_member_role',
      kind: 'permission',
      right: runs,
      description:
        'Add a person of this Wica to an organization, or change their role in it, for good or until a moment.',
      input: object(
        { organization: ORGANIZATION_ID, person: PERSON_ID, role: ROLE, until: UNTIL_INPUT },
        ['organization', 'person', 'role'],
      ),
      says: async (call, input) =>
        isRole(input.role)
          ? roleSaid(call, input, idOf(input.person), input.role)
          : new Refusal('InvalidRequest', WHICH_ROLE),
      run: async ({ principal }, input) =>
        isRole(input.role)
          ? changeRole(principal, idOf(input.organization), idOf(input.person), input.role, input)
          : new Refusal('InvalidRequest', WHICH_ROLE),
    },
    {
      name: 'add_member_by_email',
      kind: 'permission',
      right: runs,
      description:
        'Add to an organization the person whose confirmed email address it is, for good or until a moment.',
      input: object(
        {
          organization: ORGANIZATION_ID,
          email: text('The email address of the person.'),
          role: ROLE,
          until: UNTIL_INPUT,
        },
        ['organization', 'email', 'role'],
      ),
      async says(call, input) {
        if (!isRole(input.role)) return new Refusal('InvalidRequest', WHICH_ROLE)
        const personId = await personOfEmail(input.email)
        return personId instanceof Refusal ? personId : roleSaid(call, input, personId, input.role)
      },
      async run({ principal }, input) {
        const { role } = input
        if (!isRole(role)) return new Refusal('InvalidRequest', WHICH_ROLE)
        const personId = await personOfEmail(input.email)
        if (personId instanceof Refusal) return personId
        const id = idOf(input.organization)
        const refused = await changeRole(principal, id, personId, role, input)
        if (refused) return refused
        const [members, accounts] = [await orgs.members(id), await everyone()]
        if (!members.ok) return failed(members.failure)
        if (accounts === null) return new Refusal('StorageUnavailable')
        const member = members.value.find((it) => it.personId === personId)
        return member ? memberView(member, accounts) : new Refusal('UnknownPerson')
      },
    },
    {
      name: 'leave_organization',
      kind: 'permission',
      right: sees,
      description: 'Leave an organization the person is a member of.',
      input: object({ organization: ORGANIZATION_ID }, ['organization']),
      async says(_call, input) {
        const where = await organizationNamed(idOf(input.organization))
        return where instanceof Refusal ? where : `Leave ${where}.`
      },
      async run({ person }, input) {
        const id = idOf(input.organization)
        const members = await orgs.members(id)
        if (!members.ok) return failed(members.failure)
        if (!members.value.some((member) => member.personId === person))
          return new Refusal('NotAMember')
        return done(await orgs.removeMember(id, person))
      },
    },
    {
      name: 'remove_member',
      kind: 'permission',
      right: runs,
      description: 'Remove a person from an organization, for good or until a moment.',
      input: object({ organization: ORGANIZATION_ID, person: PERSON_ID, until: UNTIL_INPUT }, [
        'organization',
        'person',
      ]),
      says: (call, input) => roleSaid(call, input, idOf(input.person), null),
      run: ({ principal }, input) =>
        changeRole(principal, idOf(input.organization), idOf(input.person), null, input),
    },
    {
      name: 'set_spending_limit',
      kind: 'change',
      administers: true,
      right: setsLimit,
      description:
        'Set or remove the monthly spending limit of the whole Wica, of an organization, of a member in an organization, or of a person.',
      input: object(
        {
          organization: text('The organization; leave out for the whole Wica or a person.'),
          person: text('The person; leave out for the whole Wica or a whole organization.'),
          cap: {
            description:
              'The limit: {"kind":"amount","amount":20} in dollars, {"kind":"share","share":0.5} of the level above, or null to remove it.',
          },
        },
        ['cap'],
      ),
      async run(_call, input) {
        const cap = readCap(input.cap)
        if (cap === undefined) return new Refusal('InvalidRequest')
        const path: QuotaPath = [
          ...(typeof input.organization === 'string'
            ? [{ kind: 'organization', id: input.organization } as const]
            : []),
          ...(typeof input.person === 'string'
            ? [{ kind: 'person', id: input.person } as const]
            : []),
        ]
        const set = await quotas.setCap(path, cap)
        return set.ok ? null : capRefusal(set.failure)
      },
    },
    {
      name: 'read_instance_limits',
      kind: 'read',
      administers: true,
      right: administers,
      description:
        'For an administrator of this Wica: read what the whole Wica and each person may spend this month, and spent so far.',
      input: NOTHING,
      async run() {
        const listed = await people.list()
        if (!listed.ok) return new Refusal('StorageUnavailable')
        const at = now()
        const read = await quotas.spending(
          [[], ...listed.value.map((person) => [{ kind: 'person', id: person.id } as const])],
          at,
        )
        if (!read.ok) return capRefusal(read.failure)
        const [instance, ...each] = read.value
        return {
          since: monthOf(at).toISOString(),
          instance: spendingView(instance),
          people: listed.value.map((person, i) => ({
            personId: person.id,
            name: person.name,
            ...spendingView(each[i]),
          })),
        }
      },
    },
    {
      name: 'read_organization_limits',
      kind: 'read',
      administers: true,
      right: limits,
      description:
        'Read what an organization and each of its members may spend this month, and spent so far.',
      input: object({ organization: ORGANIZATION_ID }, ['organization']),
      async run(_call, input) {
        const id = idOf(input.organization)
        const members = await orgs.members(id)
        if (!members.ok) return failed(members.failure)
        const accounts = await everyone()
        if (accounts === null) return new Refusal('StorageUnavailable')
        const at = now()
        const node = { kind: 'organization', id } as const
        const read = await quotas.spending(
          [
            [node],
            ...members.value.map((member) => [
              node,
              { kind: 'person', id: member.personId } as const,
            ]),
          ],
          at,
        )
        if (!read.ok) return capRefusal(read.failure)
        const [whole, ...each] = read.value
        return {
          since: monthOf(at).toISOString(),
          organization: spendingView(whole),
          members: members.value.map((member, i) => ({
            personId: member.personId,
            name: accounts.get(member.personId)?.name ?? '',
            ...spendingView(each[i]),
          })),
        }
      },
    },
    {
      name: 'list_administrators',
      kind: 'read',
      administers: true,
      right: administers,
      description: 'For an administrator of this Wica: list its administrators.',
      input: NOTHING,
      async run() {
        const [admins, ends] = await Promise.all([orgs.instanceAdmins(), orgs.instanceAdminEnds()])
        if (!admins.ok) return failed(admins.failure)
        if (!ends.ok) return failed(ends.failure)
        const temporary = ends.value.map((it) => ({ ...it, until: it.until.toISOString() }))
        return { admins: admins.value, temporary } satisfies InstanceAdminsView
      },
    },
    {
      name: 'add_administrator',
      kind: 'permission',
      right: administers,
      description: 'Make a person an administrator of this Wica, for good or until a moment.',
      input: object({ person: PERSON_ID, until: UNTIL_INPUT }, ['person']),
      says: administratorSaid(true),
      run: (_call, input) => changeAdministrator(idOf(input.person), true, input),
    },
    {
      name: 'remove_administrator',
      kind: 'permission',
      right: administers,
      description:
        'Make a person no longer an administrator of this Wica, for good or until a moment.',
      input: object({ person: PERSON_ID, until: UNTIL_INPUT }, ['person']),
      says: administratorSaid(false),
      run: (_call, input) => changeAdministrator(idOf(input.person), false, input),
    },
    {
      name: 'use_setup_token',
      kind: 'permission',
      right: 'settings.manage',
      description:
        'Make the person the first administrator of this Wica, with the code its server printed.',
      input: object({ token: text('The code the server printed in its log.') }, ['token']),
      secrets: [{ name: 'token', label: 'Setup code' }],
      says: async () => 'Make you the first administrator of this Wica.',
      async run({ person, secrets }) {
        const guest = await options.authorization.isGuest(person)
        if (!guest.ok) return new Refusal('StorageUnavailable')
        if (guest.value) return new Refusal('Forbidden', 'Create your account first.')
        const token = secrets?.token?.trim() ?? ''
        if (token === '' || token.length > 200) return new Refusal('InvalidRequest')
        const used = await orgs.useSetupToken(await setupTokenHash(token), person, now())
        if (!used.ok) return failed(used.failure)
        return used.value
          ? null
          : new Refusal('InvalidSetupToken', 'This code is not valid, or it was used already.')
      },
    },
    {
      name: 'read_sign_up',
      kind: 'read',
      administers: true,
      right: administers,
      description:
        'For an administrator of this Wica: read who may create an account, and the addresses invited.',
      input: NOTHING,
      async run() {
        const [mode, invitations] = await Promise.all([signUp.mode(), signUp.invitations()])
        if (!mode.ok || !invitations.ok) return new Refusal('StorageUnavailable')
        return {
          mode: mode.value,
          invitations: invitations.value.map((invitation) => ({
            email: invitation.email,
            invitedBy: invitation.invitedBy,
            invitedAt: invitation.invitedAt.toISOString(),
          })),
        } satisfies SignUpView
      },
    },
    {
      name: 'set_sign_up',
      kind: 'permission',
      administers: true,
      right: administers,
      description: 'For an administrator of this Wica: choose who may create an account.',
      input: object({ mode: oneOf(SIGN_UP_MODES, 'Who may create an account.') }, ['mode']),
      says: async (_call, { mode }) =>
        SIGN_UP_MODES.includes(mode as SignUpMode)
          ? SIGN_UP_SAID[mode as SignUpMode]
          : new Refusal('InvalidRequest', `The mode is one of ${SIGN_UP_MODES.join(', ')}.`),
      async run(_call, input) {
        const mode = input.mode
        if (!SIGN_UP_MODES.includes(mode as SignUpMode))
          return new Refusal('InvalidRequest', `The mode is one of ${SIGN_UP_MODES.join(', ')}.`)
        const set = await signUp.setMode(mode as SignUpMode, now())
        return set.ok ? null : new Refusal('StorageUnavailable')
      },
    },
    {
      name: 'invite_to_sign_up',
      kind: 'permission',
      administers: true,
      right: administers,
      description: 'For an administrator of this Wica: let an email address create an account.',
      input: object({ email: text('The email address.') }, ['email']),
      says: async (_call, { email }) =>
        `Let ${quoted(idOf(email))} create an account on this Wica.`,
      async run({ person }, input) {
        const email = typeof input.email === 'string' ? input.email.trim() : ''
        if (!EMAIL.test(email) || email.length > EMAIL_MAX)
          return new Refusal('InvalidRequest', 'Give an email address, such as ada@example.com.')
        const invited = await signUp.invite({
          email,
          invitedBy: person,
          invitedAt: now(),
        })
        return invited.ok ? null : new Refusal('StorageUnavailable')
      },
    },
    {
      name: 'withdraw_invitation',
      kind: 'permission',
      personal: true,
      administers: true,
      right: administers,
      description:
        'For an administrator of this Wica: withdraw the invitation of an email address.',
      input: object({ email: text('The email address.') }, ['email']),
      says: async (_call, { email }) =>
        `Withdraw the invitation of ${quoted(idOf(email))} to create an account on this Wica.`,
      async run(_call, input) {
        const withdrawn = await signUp.withdraw(idOf(input.email))
        return withdrawn.ok ? null : new Refusal('StorageUnavailable')
      },
    },
    {
      name: 'list_accounts',
      kind: 'read',
      administers: true,
      right: administers,
      description: 'For an administrator of this Wica: list its accounts.',
      input: NOTHING,
      async run() {
        const listed = await people.list()
        if (!listed.ok) return new Refusal('StorageUnavailable')
        const accounts: AdminAccountView[] = []
        const admins = await orgs.instanceAdmins()
        if (!admins.ok) return failed(admins.failure)
        const awaited = signIn?.awaited ? await signIn.awaited() : null
        if (awaited?.ok === false) return new Refusal('StorageUnavailable')
        const {
          people: late = [],
          cut = [],
          until = null,
          byAddress = false,
        } = awaited?.value ?? {}
        for (const person of listed.value)
          accounts.push({
            id: person.id,
            name: person.name,
            email: person.email,
            createdAt: person.createdAt.toISOString(),
            deactivatedAt: person.deactivatedAt?.toISOString() ?? null,
            administrator: admins.value.includes(person.id),
            move: has(late, person.id)
              ? {
                  until: until?.toISOString() ?? null,
                  byAddress: byAddress && person.email !== null,
                }
              : null,
            linkOffered: signIn?.ties
              ? has(late, person.id) || has(cut, person.id)
              : givesLinks() && person.deactivatedAt === null,
          })
        return { accounts }
      },
    },
    {
      name: 'erase_account',
      kind: 'erases',
      administers: true,
      right: administers,
      description:
        'For an administrator of this Wica: delete the account of someone else and everything it holds, for good.',
      input: object({ person: PERSON_ID }, ['person']),
      async run(_call, input) {
        const personId = idOf(input.person)
        if (!options.erasure) return new Refusal('NotOffered')
        const erased = await options.erasure.eraseAccount(personId)
        if (erased.ok) return null
        switch (erased.failure._tag) {
          case 'LastOwner':
            return new Refusal('LastOwner', 'This account is the only owner of an organization.')
          case 'LastAdministrator':
            return new Refusal('LastAdministrator', 'This account is the only administrator.')
          default:
            return new Refusal('StorageUnavailable')
        }
      },
    },
    {
      name: 'make_sign_in_link',
      kind: 'permission',
      administers: true,
      right: administers,
      makesSecret: true,
      description:
        'For an administrator of this Wica: make a link that lets one person in again, once, within a day. Where people come in through an SSO, it ties the account they had before to whom the SSO says they are. It is shown to the administrator alone, who gives it to that person.',
      input: object({ person: PERSON_ID }, ['person']),
      async says(_call, input) {
        const who = await personNamed(idOf(input.person))
        return who instanceof Refusal
          ? who
          : signIn?.ties
            ? `Make a link that gives the account of ${who} to whoever opens it and comes in through the SSO, once, within a day.`
            : `Make a link that lets whoever opens it in as ${who}, once, within a day.`
      },
      async run(call, input) {
        if (!signIn?.linkFor) return new Refusal('NotOffered', 'Nobody needs a link here.')
        const accounts = await everyone()
        if (accounts === null) return new Refusal('StorageUnavailable')
        const person = accounts.get(idOf(input.person))
        if (person === undefined) return new Refusal('UnknownPerson')
        if (signIn.ties) {
          const awaited = await signIn.awaited?.()
          if (!awaited?.ok) return new Refusal('StorageUnavailable')
          const { people: late, cut } = awaited.value
          if (!has([...late, ...cut], person.id))
            return new Refusal('NotOffered', `${person.name} comes in through the SSO already.`)
        } else if (person.deactivatedAt !== null) return new Refusal('UnknownPerson')
        const basis = basisOf(call.principal)
        const made = await signIn.linkFor(
          person.id,
          basis === null ? {} : { from: { of: call.person, basis } },
        )
        if (!made.ok) return new Refusal('StorageUnavailable')
        if (made.value === null) return new Refusal('Unauthenticated')
        const until = made.value.until.toISOString()
        return new WithSecret({ until }, { url: made.value.url, until } satisfies SignInLinkView)
      },
    },
    {
      name: 'give_access_back',
      kind: 'permission',
      administers: true,
      right: administers,
      description:
        'For an administrator of this Wica: give someone their access back, with everything they had, after an SSO this Wica no longer uses took it from them.',
      input: object({ person: PERSON_ID }, ['person']),
      async says(_call, input) {
        const who = await personNamed(idOf(input.person))
        return who instanceof Refusal
          ? who
          : `Give ${who} their access to this Wica back, with everything they had.`
      },
      async run(_call, input) {
        if (!givesLinks()) return new Refusal('NotOffered', 'The SSO decides who has access here.')
        const given = await people.setDeactivated(idOf(input.person), null)
        if (!given.ok) return new Refusal('StorageUnavailable')
        return given.value ? null : new Refusal('UnknownPerson')
      },
    },
    {
      name: 'read_spending',
      kind: 'read',
      right: 'settings.manage',
      description:
        'Read what the person spent on models this month and their limit, for their own work or for an organization they belong to.',
      input: object({ organization: text('The organization; their own work when left out.') }),
      async run({ person }, input) {
        const { organization: named } = input
        let path: QuotaPath = [{ kind: 'person', id: person }]
        if (typeof named === 'string' && named !== '') {
          const viewer = await orgs.viewer(person)
          if (!viewer.ok) return new Refusal('StorageUnavailable')
          if (!viewer.value.organizations.has(named)) return new Refusal('UnknownOrganization')
          path = [
            { kind: 'organization', id: named },
            { kind: 'person', id: person },
          ]
        }
        const at = now()
        const read = await quotas.spending([path], at)
        if (!read.ok) return new Refusal('StorageUnavailable')
        const own = read.value[0]
        return {
          since: monthOf(at).toISOString(),
          spent: own?.used ?? 0,
          limit: own?.limit ?? null,
        } satisfies OwnSpendingView
      },
    },
  ]
}
