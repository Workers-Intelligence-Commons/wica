// Skills (agentskills.io): instructions agents load when a task matches their description. The
// same section serves the person, who also sees what is shared with them (ADR 0028), an
// organization and this Wica.

import type {
  AccountView,
  SkillView,
  VisibilityView,
} from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextArea, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import {
  Aside,
  Choice,
  Empty,
  Failure,
  Heading,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
} from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { fromText } from './Connectors.tsx'
import {
  Confirm,
  Description,
  Loaded,
  ownedBy,
  ownerOf,
  Panel,
  type Scope,
  useChanges,
  useConfirm,
} from './frame.tsx'
import { manages } from './tree.ts'

/** A skill's name, as the Agent Skills format takes it. */
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/u
const WRONG_NAME = 'Use lowercase letters, digits and single dashes, 64 at most.'

export function Skills(props: { readonly scope: Scope; readonly account: AccountView }) {
  const { scope, account } = props
  const client = useWicaClient()
  const skills = useResource((c) => c.skills())
  const organization = scope.kind === 'organization' ? scope.name : undefined
  const canManage = scope.kind !== 'organization' || manages(scope.role)
  // The skill the form edits, `'new'` for a new one, `null` when the form is closed.
  const [editing, setEditing] = useState<SkillView | 'new' | null>(null)
  const remove = useConfirm(
    (skill: SkillView) => client.removeSkill(skill.id),
    skills.reload,
    organization,
  )
  const description =
    scope.kind === 'person'
      ? 'A skill holds instructions your agents load when a task matches its description. Agents see the name and the description of every skill you can use, and read the instructions only when they need them.'
      : scope.kind === 'organization'
        ? "Skills every member's agents can load."
        : 'Skills every agent on this Wica can load.'
  return (
    <Stack>
      <Description>{description}</Description>
      <Loaded
        resource={skills}
        label={
          scope.kind === 'person'
            ? 'Loading your skills'
            : scope.kind === 'organization'
              ? `Loading the skills of ${scope.name}`
              : 'Loading the skills of this Wica'
        }
        {...(organization ? { organization } : {})}
      >
        {({ skills: all }) => {
          // The person sees every skill they can use; an organization and this Wica their own.
          const shown = scope.kind === 'person' ? all : all.filter((s) => ownedBy(s.owner, scope))
          if (shown.length === 0)
            return (
              <Empty>
                {canManage
                  ? 'No skill yet. Write one, or ask an agent to write one for you: it asks you before saving it.'
                  : `${organization} shares no skill yet.`}
              </Empty>
            )
          return (
            <Rows>
              {shown.map((skill) => (
                <RowItem key={skill.id}>
                  <Stack gap={space[1]}>
                    <Row gap={space[2]}>
                      <WebText style={text.cue}>{skill.name}</WebText>
                      {scope.kind === 'person' ? (
                        <Aside>{fromText(skill.owner, account) ?? 'Yours'}</Aside>
                      ) : null}
                    </Row>
                    <WebText style={text.body}>{skill.description}</WebText>
                  </Stack>
                  <Spacer />
                  {skill.manage && canManage ? (
                    <Row gap={space[1]}>
                      <Button variant="quiet" onClick={() => setEditing(skill)}>
                        Edit
                      </Button>
                      <Button variant="quiet" onClick={() => remove.ask(skill)}>
                        Remove
                      </Button>
                    </Row>
                  ) : null}
                </RowItem>
              ))}
            </Rows>
          )
        }}
      </Loaded>
      {canManage ? (
        editing === null ? (
          <Row>
            <Button variant="primary" onClick={() => setEditing('new')}>
              New skill
            </Button>
          </Row>
        ) : (
          <SkillForm
            key={editing === 'new' ? 'new' : editing.id}
            skill={editing === 'new' ? null : editing}
            scope={scope}
            account={account}
            organization={organization}
            onDone={async () => {
              setEditing(null)
              await skills.reload()
            }}
            onCancel={() => setEditing(null)}
          />
        )
      ) : null}
      <Confirm
        {...remove.props}
        title="Remove a skill"
        question={`Remove the skill “${remove.asked?.name ?? ''}”? Your agents can no longer load it.`}
      />
    </Stack>
  )
}

function SkillForm(props: {
  readonly skill: SkillView | null
  readonly scope: Scope
  readonly account: AccountView
  readonly organization: string | undefined
  readonly onDone: () => Promise<void>
  readonly onCancel: () => void
}) {
  const client = useWicaClient()
  const { skill, scope } = props
  const [name, setName] = useState(skill?.name ?? '')
  const [when, setWhen] = useState(skill?.description ?? '')
  const [body, setBody] = useState(skill?.body ?? '')
  const [visibility, setVisibility] = useState(
    skill?.visibility.level === 'organization' ? skill.visibility.organizationId : '',
  )
  const changes = useChanges(undefined, props.organization)
  const sharing = props.account.organizations.filter((o) => manages(o.role))
  const choosesWho = scope.kind === 'person' && props.account.organizations.length > 0

  const save = async () => {
    if (changes.busy) return
    const trimmed = name.trim()
    if (!NAME.test(trimmed) || trimmed.length > 64) return changes.setFailure(WRONG_NAME)
    if (when.trim() === '' || when.length > 1024)
      return changes.setFailure('Describe when to use it in 1024 characters at most.')
    const shared: VisibilityView | undefined = choosesWho
      ? visibility === ''
        ? { level: 'private' }
        : { level: 'organization', organizationId: visibility }
      : undefined
    const fields = {
      name: trimmed,
      description: when.trim(),
      body,
      ...(shared ? { visibility: shared } : {}),
    }
    const saved = await changes.run(
      () =>
        skill === null
          ? client.addSkill({
              ...fields,
              ...(scope.kind === 'person' ? {} : { owner: ownerOf(scope) }),
            })
          : client.updateSkill(skill.id, fields),
      (failure) =>
        failure._tag === 'NameTaken' ? `You already have a skill named “${trimmed}”.` : null,
    )
    if (saved !== null) await props.onDone()
  }

  return (
    <Panel label={skill === null ? 'New skill' : `Edit ${skill.name}`}>
      <Heading level={3}>{skill === null ? 'New skill' : `Edit ${skill.name}`}</Heading>
      <TextInput
        label="Name"
        hint="Lowercase letters, digits and single dashes, 64 at most, such as weekly-report."
        value={name}
        maxLength={64}
        onChange={(e) => setName(e.target.value)}
      />
      <TextArea
        label="When to use it"
        hint="Your agents read this to decide when to load the skill. 1024 characters at most."
        value={when}
        maxLength={1024}
        rows={3}
        onChange={(e) => setWhen(e.target.value)}
      />
      <TextArea
        label="Instructions"
        hint="In Markdown."
        value={body}
        rows={10}
        onChange={(e) => setBody(e.target.value)}
      />
      {choosesWho ? (
        <Choice
          label="Who can use it"
          options={[
            { value: '', label: 'Only you' },
            ...sharing.map((o) => ({ value: o.id, label: `Members of ${o.name}` })),
          ]}
          value={visibility}
          onChange={setVisibility}
        />
      ) : null}
      <Failure>{changes.failure}</Failure>
      <Row gap={space[2]}>
        <Button variant="primary" disabled={changes.busy} onClick={() => void save()}>
          Save the skill
        </Button>
        <Button variant="quiet" onClick={props.onCancel}>
          Cancel
        </Button>
      </Row>
    </Panel>
  )
}
