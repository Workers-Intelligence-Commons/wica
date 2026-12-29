// The organizations of this Wica, for its administrators (ADR 0020): they create one, and open
// any of them to manage it as its owner would.

import { fixedFirstSegments } from '@workers-intelligence-commons/wica-client/api'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { useWords } from '../language/i18n.ts'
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
  RowWords,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { text } from '../ui/theme.ts'
import { Loaded, Panel, useChanges } from './frame.tsx'
import { dateText } from './tree.ts'
import { basePath } from '../navigation.ts'
import { slugOf } from '../ui/slug.ts'

/** The identifier of an organization, as Wica takes it. */
const ORG_ID = /^[a-z0-9][a-z0-9-]{0,62}$/u

export function Organizations() {
  const t = useWords()
  const client = useWicaClient()
  const organizations = useResource((c) => c.organizations())
  const changes = useChanges(organizations.reload)
  const [name, setName] = useState('')
  const [id, setId] = useState('')
  const [wrong, setWrong] = useState<string | null>(null)
  const create = async () => {
    if (changes.busy || !name.trim()) return
    // The name gives the identifier until the person writes their own.
    const wanted = slugOf(id.trim() === '' ? name : id, 63)
    setId(wanted)
    if (!ORG_ID.test(wanted)) return setWrong(t('settings:idWrong'))
    if ((fixedFirstSegments as readonly string[]).includes(wanted))
      return setWrong(t('settings:idReserved'))
    const done = await changes.run(
      () => client.createOrganization({ id: wanted, name: name.trim() }),
      (failure) =>
        failure._tag === 'OrganizationExists'
          ? t('settings:idTaken')
          : failure._tag === 'InvalidRequest'
            ? t('settings:idLetters')
            : null,
    )
    if (done === null) return
    // The account now names the new organization, so the column shows it.
    location.assign(`${basePath()}/settings/organizations/${encodeURIComponent(wanted)}/members`)
  }
  return (
    <Stack>
      <Loaded resource={organizations} label={t('settings:organizationsLoading')}>
        {({ organizations: list }) =>
          list.length === 0 ? (
            <Empty>{t('settings:noOrganization')}</Empty>
          ) : (
            <Rows>
              {list
                .toSorted((a, b) => a.name.localeCompare(b.name))
                .map((organization) => (
                  <RowItem key={organization.id}>
                    <RowWords>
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
                      <Aside>
                        {t('settings:organizationCreated', {
                          date: dateText(organization.createdAt),
                        })}
                      </Aside>
                    </RowWords>
                  </RowItem>
                ))}
            </Rows>
          )
        }
      </Loaded>
      <Panel label={t('settings:newOrganization')}>
        <Heading level={3}>{t('settings:newOrganization')}</Heading>
        <TextInput
          label={t('settings:name')}
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
        />
        <TextInput
          label={t('settings:identifier')}
          hint={t('settings:identifierHint')}
          error={wrong}
          value={id}
          maxLength={63}
          onChange={(e) => {
            setId(e.target.value)
            setWrong(null)
          }}
          onBlur={() => setId(slugOf(id, 63))}
          {...submitOnEnter(() => void create())}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={changes.busy}
            disabled={!name.trim()}
            onClick={() => void create()}
            label={t('settings:create')}
          />
        </Row>
        <Help>{t('settings:becomeOwner')}</Help>
      </Panel>
    </Stack>
  )
}
