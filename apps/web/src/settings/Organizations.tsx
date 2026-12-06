// Members and roles (ADR 0020): the instance's admins create organizations and name other admins;
// an organization's admins give its members a role, and only its owners touch an owner. The hub
// decides every change; a refusal shows here as it comes.

import type {
  ClientResult,
  MemberView,
  OrganizationView,
  RoleName,
} from '@workers-intelligence-commons/wica-hub-client'
import { ROLE_NAMES } from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient, useSession } from '@workers-intelligence-commons/wica-hub-react'
import { Button, Skeleton, TextInput } from '@workers-intelligence-commons/components'
import { useCallback, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { describe } from '../failures.ts'
import {
  Choice,
  Empty,
  Failure,
  Heading,
  Ledger,
  P,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { color, space, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { useLoad } from './load.tsx'
import { Secrets } from './Secrets.tsx'

const ROLE_OPTIONS = ROLE_NAMES.map((role) => ({ value: role, label: role }))

/** What each role may do, as the hub's fixed roles give it. */
const ROLE_HINT =
  'A viewer sees what the organization shares; a member also talks to its agents and uses its machines, Connectors and secrets; an admin also manages them, the members and the quotas; an owner also makes and removes owners.'

/** The identifier of an organization, as the hub takes it. */
const ORG_ID = /^[a-z0-9][a-z0-9-]{0,62}$/

/** Runs a change and holds its failure, the way every form of this section does. */
function useChange() {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const run = async (work: () => ClientResult<unknown>) => {
    setBusy(true)
    setFailure(null)
    const done = await work()
    setBusy(false)
    if (!done.ok) setFailure(describe(done.failure))
    return done.ok
  }
  return { busy, failure, run }
}

export function Organizations() {
  const client = useHubClient()
  const session = useSession()
  const [list, reload] = useLoad(client.organizations)
  const [open, setOpen] = useState<string | null>(null)
  const me = session.state === 'ready' && session.session.kind === 'person' ? session.session : null

  return (
    <Stack>
      {me ? (
        <P>
          Your identifier on this hub is <Ledger>{me.personId}</Ledger>: an admin adds you to an
          organization with it.
        </P>
      ) : null}
      {list.state === 'loading' ? (
        <Skeleton lines={3} label="Loading the organizations" />
      ) : list.state === 'ready' ? (
        <InstanceAdmin
          organizations={list.value.organizations}
          reload={reload}
          open={open}
          onOpen={setOpen}
        />
      ) : list.failure._tag === 'Forbidden' ? (
        <OpenByIdentifier onOpen={setOpen} />
      ) : (
        <Failure>{describe(list.failure)}</Failure>
      )}
      {open === null ? null : <Organization key={open} id={open} />}
    </Stack>
  )
}

/** A person who is not an admin of the instance opens an organization they administer. */
function OpenByIdentifier(props: { readonly onOpen: (id: string) => void }) {
  const [id, setId] = useState('')
  const go = () => {
    if (ORG_ID.test(id.trim())) props.onOpen(id.trim())
  }
  return (
    <>
      <P>
        Only the hub's admins see every organization. If you administer one, open it by its
        identifier.
      </P>
      <TextInput
        label="Organization"
        hint="Its identifier, such as acme."
        value={id}
        onChange={(e) => setId(e.target.value)}
        {...submitOnEnter(go)}
      />
      <Row>
        <Button disabled={!ORG_ID.test(id.trim())} onClick={go}>
          Open
        </Button>
      </Row>
    </>
  )
}

function InstanceAdmin(props: {
  readonly organizations: readonly OrganizationView[]
  readonly reload: () => Promise<void>
  readonly open: string | null
  readonly onOpen: (id: string) => void
}) {
  const client = useHubClient()
  const change = useChange()
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const ready = !change.busy && ORG_ID.test(id.trim()) && name.trim() !== ''
  const create = () => {
    if (!ready) return
    void change
      .run(() => client.createOrganization({ id: id.trim(), name: name.trim() }))
      .then(async (ok) => {
        if (!ok) return
        props.onOpen(id.trim())
        setId('')
        setName('')
        await props.reload()
      })
  }
  return (
    <>
      <Heading level={3}>Organizations</Heading>
      {props.organizations.length === 0 ? (
        <Empty>No organization yet.</Empty>
      ) : (
        <Rows>
          {props.organizations.map((organization) => (
            <RowItem key={organization.id}>
              <WebText style={text.cue}>{organization.name}</WebText>
              <Ledger>{organization.id}</Ledger>
              <Spacer />
              <Button
                variant="quiet"
                disabled={props.open === organization.id}
                onClick={() => props.onOpen(organization.id)}
              >
                Members
              </Button>
            </RowItem>
          ))}
        </Rows>
      )}
      <View style={styles.box}>
        <Heading level={3}>New organization</Heading>
        <TextInput
          label="Identifier"
          hint="Lowercase letters, digits and dashes. You become its owner."
          value={id}
          onChange={(e) => setId(e.target.value)}
          maxLength={63}
        />
        <TextInput
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={100}
          {...submitOnEnter(create)}
        />
        <Failure>{change.failure}</Failure>
        <Row>
          <Button variant="primary" disabled={!ready} onClick={create}>
            Create the organization
          </Button>
        </Row>
      </View>
      <InstanceAdmins />
      <View style={styles.box}>
        <Heading level={3}>Secrets of the hub</Heading>
        <Secrets owner={{ kind: 'instance' }} />
      </View>
    </>
  )
}

/** The people the API made admins of the instance; those the setting names stay admins. */
function InstanceAdmins() {
  const client = useHubClient()
  const [admins, reload] = useLoad(client.instanceAdmins)
  const change = useChange()
  const [person, setPerson] = useState('')
  const name = () => {
    if (change.busy || !person.trim()) return
    void change
      .run(() => client.setInstanceAdmin(person.trim(), true))
      .then(async (ok) => {
        if (ok) setPerson('')
        await reload()
      })
  }
  return (
    <View style={styles.box}>
      <Heading level={3}>Admins of the hub</Heading>
      <P>The admins the hub's setting names stay admins and are not listed here.</P>
      {admins.state === 'loading' ? (
        <Skeleton lines={2} label="Loading the admins" />
      ) : admins.state === 'failed' ? (
        <Failure>{describe(admins.failure)}</Failure>
      ) : admins.value.admins.length === 0 ? (
        <Empty>No admin named here.</Empty>
      ) : (
        <Rows>
          {admins.value.admins.map((admin) => (
            <RowItem key={admin}>
              <Ledger>{admin}</Ledger>
              <Spacer />
              <Button
                variant="quiet"
                disabled={change.busy}
                onClick={() =>
                  void change.run(() => client.setInstanceAdmin(admin, false)).then(() => reload())
                }
              >
                Remove
              </Button>
            </RowItem>
          ))}
        </Rows>
      )}
      <TextInput
        label="Person"
        hint="Their identifier on this hub."
        value={person}
        onChange={(e) => setPerson(e.target.value)}
        {...submitOnEnter(name)}
      />
      <Failure>{change.failure}</Failure>
      <Row>
        <Button disabled={change.busy || !person.trim()} onClick={name}>
          Make an admin
        </Button>
      </Row>
    </View>
  )
}

/** One organization's members and their roles. */
function Organization(props: { readonly id: string }) {
  const client = useHubClient()
  const change = useChange()
  const [found, setFound] = useState<
    | { readonly state: 'loading' }
    | {
        readonly state: 'ready'
        readonly organization: OrganizationView & { members: MemberView[] }
      }
    | { readonly state: 'failed'; readonly failure: string }
  >({ state: 'loading' })
  const [person, setPerson] = useState('')
  const [role, setRole] = useState<RoleName>('member')

  const reload = useCallback(async () => {
    const read = await client.organization(props.id)
    setFound(
      read.ok
        ? { state: 'ready', organization: read.value }
        : { state: 'failed', failure: describe(read.failure) },
    )
  }, [client, props.id])
  useEffect(() => {
    void reload()
  }, [reload])

  const apply = (work: () => ClientResult<unknown>) =>
    void change.run(work).then(async (ok) => {
      await reload()
      return ok
    })
  const add = () => {
    if (change.busy || !person.trim()) return
    void change
      .run(() => client.setMember(props.id, person.trim(), role))
      .then(async (ok) => {
        if (ok) setPerson('')
        await reload()
      })
  }

  if (found.state === 'loading') return <Skeleton lines={3} label="Loading the members" />
  if (found.state === 'failed') return <Failure>{found.failure}</Failure>
  const { organization } = found
  return (
    <View style={styles.box}>
      <Heading level={3}>Members of {organization.name}</Heading>
      <P>{ROLE_HINT}</P>
      {organization.members.length === 0 ? (
        <Empty>No member.</Empty>
      ) : (
        <Rows>
          {organization.members.map((member) => (
            <RowItem key={member.personId}>
              <Ledger>{member.personId}</Ledger>
              <Spacer />
              <Choice
                label={`Role of ${member.personId}`}
                labelHidden
                options={ROLE_OPTIONS}
                value={member.role}
                disabled={change.busy}
                onChange={(next) =>
                  apply(() => client.setMember(organization.id, member.personId, next))
                }
              />
              <Button
                variant="quiet"
                disabled={change.busy}
                onClick={() => apply(() => client.removeMember(organization.id, member.personId))}
              >
                Remove
              </Button>
            </RowItem>
          ))}
        </Rows>
      )}
      <TextInput
        label="Person"
        hint="Their identifier on this hub."
        value={person}
        onChange={(e) => setPerson(e.target.value)}
        {...submitOnEnter(add)}
      />
      <Choice label="Role" options={ROLE_OPTIONS} value={role} onChange={setRole} />
      <Failure>{change.failure}</Failure>
      <Row>
        <Button disabled={change.busy || !person.trim()} onClick={add}>
          Add the member
        </Button>
      </Row>
      <Heading level={3}>Secrets of {organization.name}</Heading>
      <Secrets owner={{ kind: 'organization', id: organization.id }} />
    </View>
  )
}

const styles = StyleSheet.create({
  box: {
    gap: space[3],
    padding: space[4],
    borderWidth: 1,
    borderColor: color.line,
  },
})
