// How people come in to this Wica (ADR 0081): the variables of its server choose it, so this only
// shows it. Behind an SSO, the directory of the company may also create and remove people (SCIM),
// with a token made here and shown once.

import type { ScimGroupView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { LinkButton } from '../../Link.tsx'
import { Form, useFields } from '../../signing/form.tsx'
import {
  Choice,
  Failure,
  Heading,
  Help,
  Ledger,
  P,
  Row,
  RowItem,
  Rows,
  RowWords,
  Spacer,
  Stack,
  submitOnEnter,
} from '../../ui/kit.tsx'
import { space, text } from '../../ui/theme.ts'
import { WebText } from '../../ui/web.ts'
import { Confirm, Description, Fold, useChanges, useConfirm } from '../frame.tsx'
import { ROLE_TITLES } from '../tree.ts'
import { type InstanceSection, Problem, saidBy, useCheck } from './frame.tsx'
import { Visitors } from './Visitors.tsx'

export function PeopleSignIn(props: InstanceSection) {
  if (props.settings.signIn === null) return null
  return (
    <Stack>
      <Way {...props} />
      <Visitors {...props} />
    </Stack>
  )
}

function Way({ settings, reload }: InstanceSection) {
  const { signIn, email } = settings
  if (signIn === null) return null
  if (signIn.sso === null)
    return (
      <Stack>
        <Description>
          {email === null
            ? 'Wica lets people in itself, with a passkey or a password. It sends no email yet, so someone who loses both needs a link from you.'
            : 'Wica lets people in itself: with a link sent by email, a passkey or a password.'}
        </Description>
        {email === null ? (
          <Row>
            <LinkButton
              look="ink"
              to={{ page: 'settings', place: { group: 'wica', section: 'email' } }}
              label="Set up emails"
            />
          </Row>
        ) : null}
        <Fold title="Use the accounts of your company instead">
          <P>
            Wica can leave sign-in to an SSO that speaks OpenID Connect, such as Keycloak or
            Zitadel. Whoever runs the server sets <Ledger>WICA_SIGN_IN</Ledger> to{' '}
            <Ledger>sso</Ledger> with its address, and starts Wica again. People keep their account
            when both know the same confirmed email address, or with a link you give them. Once an
            administrator came in that way, the others have two weeks to do it.
          </P>
        </Fold>
      </Stack>
    )
  return <BySso settings={settings} reload={reload} sso={signIn.sso} />
}

function BySso({
  settings,
  reload,
  sso,
}: InstanceSection & {
  readonly sso: NonNullable<NonNullable<InstanceSection['settings']['signIn']>['sso']>
}) {
  const check = useCheck('sso', true, sso.url)
  return (
    <Stack>
      <Problem check={check} meanwhile="Until then, some people or all of them cannot come in." />
      <Description>
        People sign in through the SSO of your company. The server of this Wica chose it when it
        started, so it changes there, not here.
      </Description>
      <Rows>
        {(
          [
            ['Address of the SSO', sso.url],
            ['Client identifier', sso.clientId],
            ['Return address, which the SSO asks for', sso.returnAddress],
          ] as const
        ).map(([name, value]) => (
          <RowItem key={name}>
            <RowWords>
              <WebText style={text.cue}>{name}</WebText>
              <Ledger style={styles.long}>{value}</Ledger>
            </RowWords>
          </RowItem>
        ))}
      </Rows>
      <Directory settings={settings} reload={reload} />
    </Stack>
  )
}

function Directory({ settings, reload }: InstanceSection) {
  const client = useWicaClient()
  const changes = useChanges(reload)
  const [token, setToken] = useState<string | null>(null)
  const { scim } = settings
  const removal = useConfirm<true>(() => client.removeScim(), reload)
  const renewal = useConfirm<true>(async () => {
    const made = await client.makeScimToken()
    if (made.ok) setToken(made.value.token)
    return made
  }, reload)
  const make = async () => {
    if (changes.busy) return
    const made = await changes.run(() => client.makeScimToken())
    if (made !== null) setToken(made.token)
  }
  return (
    <>
      <Heading level={3}>Company directory</Heading>
      <P>
        Without it, Wica asks the SSO every hour whether each person still has access. With it, your
        directory creates and removes people as they join and leave (SCIM).
      </P>
      {scim === null ? (
        <Row>
          <Button busy={changes.busy} onClick={() => void make()} label="Connect the directory" />
        </Row>
      ) : (
        <>
          <Rows>
            <RowItem>
              <RowWords>
                <WebText style={text.cue}>Address to give your directory</WebText>
                <Ledger style={styles.long}>{scimAddress(settings)}</Ledger>
              </RowWords>
              <Spacer />
              <Row gap={space[1]}>
                <Button variant="quiet" onClick={() => renewal.ask(true)} label="New token" />
                <Button variant="quiet" onClick={() => removal.ask(true)} label="Disconnect" />
              </Row>
            </RowItem>
          </Rows>
          <SamePerson claim={scim.claim} reload={reload} />
          <Groups groups={scim.groups} reload={reload} />
        </>
      )}
      <Failure>{changes.failure}</Failure>
      <Confirm
        {...renewal.props}
        title="Make a new token"
        action="Make a new token"
        question="Make a new token? The directory stops working with the former one at once, until you give it the new one."
      />
      <Confirm
        {...removal.props}
        title="Disconnect the directory"
        action="Disconnect"
        question="Disconnect the directory? The people it made stay, and go on signing in through the SSO."
      />
      <Dialog
        open={token !== null}
        onClose={() => setToken(null)}
        title="The token of your directory"
        closeLabel="Close"
      >
        <View style={styles.window}>
          <P>Copy this token into your directory now. Wica will not show it again.</P>
          <Ledger style={styles.long}>{token}</Ledger>
          <Row gap={space[2]}>
            <Button onClick={() => void navigator.clipboard?.writeText(token ?? '')} label="Copy" />
            <Button variant="primary" onClick={() => setToken(null)} label="I copied it" />
          </Row>
        </View>
      </Dialog>
    </>
  )
}

const scimAddress = ({ signIn }: InstanceSection['settings']) =>
  `${new URL(signIn?.sso?.returnAddress ?? location.href).origin}/scim/v2`

/** How Wica knows that the SSO and the directory speak of the same person. */
function SamePerson(props: { readonly claim: string; readonly reload: () => Promise<void> }) {
  const client = useWicaClient()
  const changes = useChanges(props.reload)
  const [claim, setClaim] = useState(props.claim)
  const fields = useFields()
  const save = async () => {
    if (changes.busy || claim.trim() === props.claim) return
    await changes.run(() => client.setScimClaim(claim.trim()), saidBy)
  }
  return (
    <Fold title="If people your directory sent cannot sign in" open={props.claim !== 'sub'}>
      <P>
        Your directory gives each person an identifier, which it sends to Wica as{' '}
        <Ledger>externalId</Ledger>. The SSO must say the same identifier when that person signs in.
        Most say it in the claim <Ledger>sub</Ledger>. Some say it in another one: the page of your
        SSO about its ID tokens names it.
      </P>
      <Form box={fields.box}>
        <TextInput
          label="Claim that holds the identifier"
          hint="It has to name one person for good, unlike a name or an email address."
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={claim}
          onChange={(e) => setClaim(e.target.value)}
          {...submitOnEnter(() => void save())}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button busy={changes.busy} onClick={() => void save()} label="Save the claim" />
        </Row>
      </Form>
    </Fold>
  )
}

type Role = ScimGroupView['role']
const ROLES = (Object.keys(ROLE_TITLES) as Role[]).map((value) => ({
  value,
  label: ROLE_TITLES[value],
}))

/** The role each group of the directory gives in an organization. */
function Groups(props: {
  readonly groups: readonly ScimGroupView[]
  readonly reload: () => Promise<void>
}) {
  const client = useWicaClient()
  const changes = useChanges(props.reload)
  const [group, setGroup] = useState('')
  const [organization, setOrganization] = useState('')
  const [role, setRole] = useState<Role>('member')
  const fields = useFields()
  const set = (groups: readonly ScimGroupView[], key = '') =>
    changes.run(() => client.setScimGroups(groups), saidBy, key)
  const add = async () => {
    if (changes.busy) return
    const whole = fields.check({
      group: group.trim() === '' ? 'Write the name of the group.' : null,
      organization: organization.trim() === '' ? 'Write the organization.' : null,
    })
    if (!whole) return
    const added = { group: group.trim(), organization: organization.trim(), role }
    const done = await set([...props.groups.filter((it) => it.group !== added.group), added])
    if (done === null) return
    setGroup('')
    setOrganization('')
  }
  return (
    <Fold title="What each group gives" open={props.groups.length > 0}>
      <P>
        A group of your directory can give its members a role in an organization. In such an
        organization, the directory alone decides who is a member.
      </P>
      {props.groups.length === 0 ? null : (
        <Rows>
          {props.groups.map((it) => (
            <RowItem key={it.group}>
              <RowWords>
                <WebText style={text.cue}>{it.group}</WebText>
                <Help>
                  {ROLE_TITLES[it.role]} in {it.organization}
                </Help>
              </RowWords>
              <Spacer />
              <Button
                variant="quiet"
                busy={changes.on(it.group)}
                disabled={changes.busy}
                onClick={() =>
                  void set(
                    props.groups.filter((other) => other !== it),
                    it.group,
                  )
                }
                label="Remove"
              />
            </RowItem>
          ))}
        </Rows>
      )}
      <Form box={fields.box}>
        <TextInput
          label="Group of the directory"
          value={group}
          error={fields.wrong.group}
          onChange={(e) => {
            fields.mend('group')
            setGroup(e.target.value)
          }}
        />
        <TextInput
          label="Organization"
          hint="Its identifier, such as sales. Wica creates it if it does not exist."
          autoCapitalize="none"
          value={organization}
          error={fields.wrong.organization}
          onChange={(e) => {
            fields.mend('organization')
            setOrganization(e.target.value)
          }}
          {...submitOnEnter(() => void add())}
        />
        <Choice label="Role" options={ROLES} value={role} onChange={setRole} />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button busy={changes.on('')} onClick={() => void add()} label="Add the group" />
        </Row>
      </Form>
    </Fold>
  )
}

const styles = StyleSheet.create({
  window: { gap: space[4], minWidth: 280, maxWidth: 560 },
  long: { wordBreak: 'break-all' } as never,
})
