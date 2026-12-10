// The organizations of this Wica, for its administrators (ADR 0020): they create one, and open
// any of them to manage it as its owner would.

import { fixedFirstSegments } from '@workers-intelligence-commons/wica-client/api'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { Link } from '../Link.tsx'
import {
  Aside,
  Empty,
  Failure,
  Heading,
  Help,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { text } from '../ui/theme.ts'
import { Loaded, Panel, useChanges } from './frame.tsx'
import { dateText } from './tree.ts'
import { basePath } from '../navigation.ts'

/** The identifier of an organization, as Wica takes it. */
const ORG_ID = /^[a-z0-9][a-z0-9-]{0,62}$/u

export function Organizations() {
  const client = useWicaClient()
  const organizations = useResource((c) => c.organizations())
  const changes = useChanges(organizations.reload)
  const [name, setName] = useState('')
  const [id, setId] = useState('')
  const create = async () => {
    if (changes.busy || !name.trim()) return
    if (!ORG_ID.test(id.trim()))
      return changes.setFailure('Use lowercase letters, digits and dashes.')
    if ((fixedFirstSegments as readonly string[]).includes(id.trim()))
      return changes.setFailure(
        'Wica’s addresses already use this word. Choose another identifier.',
      )
    const done = await changes.run(
      () => client.createOrganization({ id: id.trim(), name: name.trim() }),
      (failure) =>
        failure._tag === 'OrganizationExists'
          ? 'An organization already uses this identifier.'
          : failure._tag === 'InvalidRequest'
            ? 'Use lowercase letters, digits and dashes.'
            : null,
    )
    if (done === null) return
    // The account now names the new organization, so the column shows it.
    location.assign(`${basePath()}/settings/organizations/${encodeURIComponent(id.trim())}/members`)
  }
  return (
    <Stack>
      <Loaded resource={organizations} label="Loading the organizations of this Wica">
        {({ organizations: list }) =>
          list.length === 0 ? (
            <Empty>No organization yet.</Empty>
          ) : (
            <Rows>
              {list.map((organization) => (
                <RowItem key={organization.id}>
                  <Link
                    to={{
                      page: 'settings',
                      place: {
                        group: 'organization',
                        organizationId: organization.id,
                        section: 'members',
                      },
                    }}
                    style={text.cue}
                  >
                    {organization.name}
                  </Link>
                  <Spacer />
                  <Aside>Created on {dateText(organization.createdAt)}</Aside>
                </RowItem>
              ))}
            </Rows>
          )
        }
      </Loaded>
      <Panel label="New organization">
        <Heading level={3}>New organization</Heading>
        <TextInput
          label="Name"
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
        />
        <TextInput
          label="Identifier"
          hint="Lowercase letters, digits and dashes, used in addresses. It cannot change later."
          value={id}
          maxLength={63}
          onChange={(e) => setId(e.target.value)}
          {...submitOnEnter(() => void create())}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button
            variant="primary"
            disabled={changes.busy || !name.trim()}
            onClick={() => void create()}
          >
            Create
          </Button>
        </Row>
        <Help>You become its owner.</Help>
      </Panel>
    </Stack>
  )
}
