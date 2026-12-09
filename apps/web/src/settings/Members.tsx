// An organization's members and their roles (ADR 0020). Every role sees the members; admins and
// owners add members, change roles and remove members, and only owners touch an owner.

import {
  type AccountView,
  type MemberView,
  ROLE_NAMES,
  type RoleName,
} from '@workers-intelligence-commons/wica-client'
import {
  useOrganization,
  useResource,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import {
  Aside,
  Choice,
  Failure,
  Heading,
  P,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { Confirm, Loaded, Panel, type Scope, useChanges, useConfirm } from './frame.tsx'
import { manages, ROLE_TITLES } from './tree.ts'
import { basePath } from '../navigation.ts'

const ROLE_OPTIONS = ROLE_NAMES.map((role) => ({ value: role, label: ROLE_TITLES[role] }))

/** What each role allows, each line adding to the one before it. */
function allowed(role: RoleName, organization: string): string[] {
  const lines: string[] = []
  if (role === 'viewer') return [`You can read what ${organization} shares with its members.`]
  lines.push(
    `You can talk to ${organization}'s Wicamarades and use its models, machines, Connectors and skills.`,
  )
  if (role === 'admin' || role === 'owner')
    lines.push('You can also manage them, the members and the usage limits.')
  if (role === 'owner') lines.push('You can also make and remove owners.')
  return lines
}

export function Members(props: {
  readonly scope: Scope & { kind: 'organization' }
  /** The person's own role, `null` for an administrator of this Wica who is not a member. */
  readonly ownRole: RoleName | null
  readonly account: AccountView
}) {
  const { scope } = props
  const client = useWicaClient()
  const organization = useOrganization(scope.id)
  const canManage = manages(scope.role)
  // Only an owner, or an administrator of this Wica, makes, changes or removes an owner.
  const owns = props.ownRole === null || props.ownRole === 'owner'
  const roles = owns ? ROLE_OPTIONS : ROLE_OPTIONS.filter((option) => option.value !== 'owner')
  const changes = useChanges(organization.reload, scope.name)
  const memberFailure = (failure: { _tag: string }) =>
    failure._tag === 'LastOwner'
      ? `${scope.name} needs at least one owner. Make someone else owner first.`
      : failure._tag === 'Forbidden'
        ? 'Only an owner can make or remove an owner.'
        : null
  const remove = useConfirm(
    (member: MemberView) => client.removeMember(scope.id, member.personId),
    organization.reload,
    scope.name,
    memberFailure,
  )
  const leave = useConfirm(
    () => client.leaveOrganization(scope.id),
    async () => location.assign(`${basePath()}/settings/profile`),
    scope.name,
    (failure) =>
      failure._tag === 'LastOwner'
        ? `${scope.name} needs at least one owner. Make someone else owner first.`
        : null,
  )
  return (
    <Stack>
      {props.ownRole === null ? (
        <P>You manage {scope.name} as an administrator of this Wica.</P>
      ) : (
        <Stack gap={space[1]}>
          <P>Your role: {ROLE_TITLES[props.ownRole]}.</P>
          {allowed(props.ownRole, scope.name).map((line) => (
            <P key={line}>{line}</P>
          ))}
        </Stack>
      )}
      <Loaded
        resource={organization}
        label={`Loading the members of ${scope.name}`}
        organization={scope.name}
      >
        {({ members }) => (
          <Rows>
            {members.map((member) => (
              <RowItem key={member.personId}>
                <WebText style={text.cue}>
                  {member.name}
                  {member.personId === props.account.id ? ' (you)' : ''}
                </WebText>
                <Spacer />
                {canManage && (owns || member.role !== 'owner') ? (
                  <>
                    <Choice
                      label={`Role of ${member.name}`}
                      labelHidden
                      options={roles}
                      value={member.role}
                      disabled={changes.busy}
                      onChange={(role) =>
                        void changes.run(
                          () => client.setMember(scope.id, member.personId, role),
                          memberFailure,
                        )
                      }
                    />
                    <Button variant="quiet" onClick={() => remove.ask(member)}>
                      Remove
                    </Button>
                  </>
                ) : (
                  <Aside>{ROLE_TITLES[member.role]}</Aside>
                )}
              </RowItem>
            ))}
          </Rows>
        )}
      </Loaded>
      <Failure>{changes.failure}</Failure>
      {canManage ? <AddMember scope={scope} roles={roles} reload={organization.reload} /> : null}
      {props.ownRole === null ? null : (
        <Row>
          <Button variant="quiet" onClick={() => leave.ask(null)}>
            Leave {scope.name}
          </Button>
        </Row>
      )}
      <Confirm
        {...remove.props}
        title="Remove a member"
        question={`Remove ${remove.asked?.name ?? ''} from ${scope.name}? They lose access to what ${scope.name} shares.`}
      />
      <Confirm
        {...leave.props}
        title={`Leave ${scope.name}`}
        action="Leave"
        question={`Leave ${scope.name}? You lose access to what it shares, until an admin adds you again.`}
      />
    </Stack>
  )
}

function AddMember(props: {
  readonly scope: Scope & { kind: 'organization' }
  /** The roles the person may give. */
  readonly roles: readonly { readonly value: RoleName; readonly label: string }[]
  readonly reload: () => Promise<void>
}) {
  const { scope } = props
  const client = useWicaClient()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<RoleName>('member')
  // Wica finds a person by an address they confirmed, by email or through a provider that vouches
  // for it. Accounts with a password on a Wica that sends no email confirm none, so the list of
  // people shows at once there.
  const methods = useResource((c) => c.signInMethods())
  const unconfirmed =
    methods.state === 'ready' &&
    methods.value.methods.some((m) => m.flow === 'accounts' && !m.emailLinks)
  // No account, or several, use the address as one confirmed it: the admin picks the person by
  // name instead.
  const [asked, setPicking] = useState(false)
  const picking = asked || unconfirmed
  const candidates = useResource(
    (c) =>
      picking
        ? c.organizationCandidates(scope.id)
        : Promise.resolve({ ok: true as const, value: { candidates: [] } }),
    `${scope.id}|${picking}`,
  )
  const changes = useChanges(props.reload, scope.name)
  const failure = (f: { _tag: string }) => {
    if (f._tag === 'UnknownPerson') {
      setPicking(true)
      return 'No account on this Wica has confirmed this address. Pick the person in the list below.'
    }
    if (f._tag === 'AmbiguousEmail') {
      setPicking(true)
      return 'Several accounts use this address. Pick the person in the list below.'
    }
    return f._tag === 'Forbidden' ? 'Only an owner can make or remove an owner.' : null
  }
  const add = async () => {
    if (changes.busy || !email.trim()) return
    const done = await changes.run(
      () => client.addMember(scope.id, { email: email.trim(), role }),
      failure,
    )
    if (done !== null) setEmail('')
  }
  return (
    <Panel label="Add a member">
      <Heading level={3}>Add a member</Heading>
      <TextInput
        label="Email address"
        type="email"
        hint={
          unconfirmed
            ? 'An address the person confirmed through a sign-in provider. For someone who signs in with a password, pick them in the list below.'
            : 'An address the person confirmed on their account. They need an account on this Wica first.'
        }
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        {...submitOnEnter(() => void add())}
      />
      <Choice label="Role" options={props.roles} value={role} onChange={setRole} />
      <Failure>{changes.failure}</Failure>
      <Row>
        <Button
          variant="primary"
          disabled={changes.busy || !email.trim()}
          onClick={() => void add()}
        >
          Add
        </Button>
      </Row>
      {picking ? (
        <Loaded resource={candidates} label="Loading the accounts">
          {({ candidates: list }) => (
            <Rows>
              {list.length === 0 ? (
                <WebText style={text.body}>Everyone on this Wica is a member already.</WebText>
              ) : null}
              {list.map((candidate) => (
                <RowItem key={candidate.id}>
                  <WebText style={text.body}>{candidate.name}</WebText>
                  <Spacer />
                  <Button
                    variant="quiet"
                    disabled={changes.busy}
                    onClick={() =>
                      void changes
                        .run(() => client.setMember(scope.id, candidate.id, role), failure)
                        .then((done) => {
                          if (done === null) return
                          setPicking(false)
                          setEmail('')
                        })
                    }
                  >
                    Add {candidate.name}
                  </Button>
                </RowItem>
              ))}
            </Rows>
          )}
        </Loaded>
      ) : null}
    </Panel>
  )
}
