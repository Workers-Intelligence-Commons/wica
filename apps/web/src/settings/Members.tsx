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
  useWayIn,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { say, useWords } from '../language/i18n.ts'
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
import { manages, momentText, ROLE_TITLES } from './tree.ts'
import { basePath } from '../navigation.ts'

const roleOptions = () => ROLE_NAMES.map((role) => ({ value: role, label: ROLE_TITLES[role] }))

/** What each role allows, each line adding to the one before it. */
function allowed(role: RoleName, organization: string): string[] {
  const lines: string[] = []
  if (role === 'viewer') return [say('settings:viewerMay', { organization })]
  lines.push(say('settings:memberMay', { organization }))
  if (role === 'admin' || role === 'owner') lines.push(say('settings:adminMay'))
  if (role === 'owner') lines.push(say('settings:ownerMay'))
  return lines
}

export function Members(props: {
  readonly scope: Scope & { kind: 'organization' }
  /** The person's own role, `null` for an administrator of this Wica who is not a member. */
  readonly ownRole: RoleName | null
  readonly account: AccountView
}) {
  const t = useWords()
  const { scope } = props
  const client = useWicaClient()
  const organization = useOrganization(scope.id)
  const canManage = manages(scope.role)
  // Only an owner, or an administrator of this Wica, makes, changes or removes an owner.
  const owns = props.ownRole === null || props.ownRole === 'owner'
  const roles = owns ? roleOptions() : roleOptions().filter((option) => option.value !== 'owner')
  const changes = useChanges(organization.reload, scope.name)
  const memberFailure = (failure: { _tag: string }) =>
    failure._tag === 'LastOwner'
      ? t('settings:lastOwner', { name: scope.name })
      : failure._tag === 'Forbidden'
        ? t('settings:ownersOnly')
        : null
  const remove = useConfirm(
    (member: MemberView) => client.removeMember(scope.id, member.personId),
    organization.reload,
    scope.name,
    memberFailure,
  )
  // Lowering one's own role cannot be taken back alone, so it asks first.
  const lower = useConfirm(
    (role: RoleName) => client.setMember(scope.id, props.account.id, role),
    async () => location.reload(),
    scope.name,
    memberFailure,
  )
  const leave = useConfirm(
    () => client.leaveOrganization(scope.id),
    async () => location.assign(`${basePath()}/settings/profile`),
    scope.name,
    (failure) =>
      failure._tag === 'LastOwner' ? t('settings:lastOwner', { name: scope.name }) : null,
  )
  return (
    <Stack>
      {props.ownRole === null ? (
        <P>{t('settings:managedAsAdmin', { name: scope.name })}</P>
      ) : (
        <Stack gap={space[1]}>
          <P>{t('settings:yourRole', { role: ROLE_TITLES[props.ownRole] })}</P>
          {allowed(props.ownRole, scope.name).map((line) => (
            <P key={line}>{line}</P>
          ))}
        </Stack>
      )}
      <Loaded
        resource={organization}
        label={t('settings:membersLoading', { name: scope.name })}
        organization={scope.name}
      >
        {({ members, setAside }) => (
          <Rows>
            {members.map((member) => (
              <RowItem key={member.personId}>
                <WebText style={text.cue}>
                  {member.personId === props.account.id
                    ? t('settings:memberYou', { name: member.name })
                    : member.name}
                </WebText>
                {member.until === null ? null : (
                  <Aside>
                    {t('settings:roleUntil', {
                      role: ROLE_TITLES[member.role],
                      date: momentText(member.until),
                    })}
                  </Aside>
                )}
                <Spacer />
                {canManage && (owns || member.role !== 'owner') ? (
                  <>
                    <Choice
                      label={t('settings:roleOf', { name: member.name })}
                      labelHidden
                      options={roles}
                      value={member.role}
                      disabled={changes.busy}
                      busyWith={
                        roles.find((r) => changes.on(`${member.personId}:${r.value}`))?.value
                      }
                      onChange={(role) => {
                        if (role === member.role) return
                        if (member.personId === props.account.id) return lower.ask(role)
                        void changes.run(
                          () => client.setMember(scope.id, member.personId, role),
                          memberFailure,
                          `${member.personId}:${role}`,
                        )
                      }}
                    />
                    {/* The person leaves with the button under the list, which says what they lose. */}
                    {member.personId === props.account.id ? null : (
                      <Button
                        variant="quiet"
                        onClick={() => remove.ask(member)}
                        label={t('settings:remove')}
                      />
                    )}
                  </>
                ) : (
                  <Aside>{ROLE_TITLES[member.role]}</Aside>
                )}
              </RowItem>
            ))}
            {setAside.map((person) => (
              <RowItem key={person.personId}>
                <WebText style={text.cue}>{person.name}</WebText>
                <Aside>{t('settings:notMemberUntil', { date: momentText(person.until) })}</Aside>
              </RowItem>
            ))}
          </Rows>
        )}
      </Loaded>
      <Failure>{changes.failure}</Failure>
      {canManage ? <AddMember scope={scope} roles={roles} reload={organization.reload} /> : null}
      {props.ownRole === null ? null : (
        <Row>
          <Button
            variant="quiet"
            onClick={() => leave.ask(null)}
            label={t('settings:leaveOrganization')}
          />
        </Row>
      )}
      <Confirm
        {...remove.props}
        title={t('settings:removeMember')}
        question={t('settings:removeMemberAsk', {
          name: remove.asked?.name ?? '',
          organization: scope.name,
        })}
      />
      <Confirm
        {...lower.props}
        title={t('settings:changeOwnRole')}
        action={t('settings:changeMyRole')}
        question={t('settings:becomeAsk', {
          role: lower.asked === null ? '' : ROLE_TITLES[lower.asked],
          name: scope.name,
        })}
      />
      <Confirm
        {...leave.props}
        title={t('settings:leaveOrganization')}
        action={t('settings:leave')}
        question={t('settings:leaveAsk', { name: scope.name })}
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
  const t = useWords()
  const { scope } = props
  const client = useWicaClient()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<RoleName>('member')
  // Wica finds a person by the address they confirmed. On a Wica that sends no email nobody
  // confirms any, so the list of people shows at once there.
  const way = useWayIn()
  const unconfirmed =
    way.state === 'ready' &&
    way.value.mode === 'sign-in' &&
    way.value.way === 'wica' &&
    !way.value.emailLinks
  // An address nobody confirmed: the admin picks the person by name instead.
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
      return t('settings:addressUnconfirmed')
    }
    return f._tag === 'Forbidden' ? t('settings:ownersOnly') : null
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
    <Panel label={t('settings:addMember')}>
      <Heading level={3}>{t('settings:addMember')}</Heading>
      <TextInput
        label={t('settings:emailAddress')}
        type="email"
        hint={unconfirmed ? t('settings:memberNoEmail') : t('settings:memberAddress')}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        {...submitOnEnter(() => void add())}
      />
      <Choice label={t('settings:role')} options={props.roles} value={role} onChange={setRole} />
      <Failure>{changes.failure}</Failure>
      <Row>
        <Button
          variant="primary"
          busy={changes.on('')}
          disabled={changes.busy || !email.trim()}
          onClick={() => void add()}
          label={t('settings:add')}
        />
      </Row>
      {picking ? (
        <Loaded resource={candidates} label={t('settings:candidatesLoading')}>
          {({ candidates: list }) => (
            <Rows>
              {list.length === 0 ? (
                <WebText style={text.body}>{t('settings:allMembers')}</WebText>
              ) : null}
              {list.map((candidate) => (
                <RowItem key={candidate.id}>
                  <WebText style={text.body}>{candidate.name}</WebText>
                  <Spacer />
                  <Button
                    variant="quiet"
                    busy={changes.on(candidate.id)}
                    disabled={changes.busy}
                    onClick={() =>
                      void changes
                        .run(
                          () => client.setMember(scope.id, candidate.id, role),
                          failure,
                          candidate.id,
                        )
                        .then((done) => {
                          if (done === null) return
                          setPicking(false)
                          setEmail('')
                        })
                    }
                    aria-label={t('settings:addNamed', { name: candidate.name })}
                    label={t('settings:add')}
                  />
                </RowItem>
              ))}
            </Rows>
          )}
        </Loaded>
      ) : null}
    </Panel>
  )
}
