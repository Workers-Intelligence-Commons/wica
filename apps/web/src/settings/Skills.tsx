// Skills (agentskills.io): instructions agents load when a task matches their description. The
// same section serves the person, who also sees what is shared with them (ADR 0028), an
// organization and this Wica.

import type { AccountView, SkillView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextArea, TextInput } from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import {
  Aside,
  Choice,
  Empty,
  Failure,
  Heading,
  Row,
  RowItem,
  Rows,
  RowWords,
  Stack,
} from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { useFocusBack, useFocusFirstField } from '../ui/focus.ts'
import { slugOf } from '../ui/slug.ts'
import { WebText } from '../ui/web.ts'
import { shareWithCircle } from './circle.ts'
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
const WRONG_NAME = 'Write a name with letters or digits.'

export function Skills(props: { readonly scope: Scope; readonly account: AccountView }) {
  const { scope, account } = props
  const client = useWicaClient()
  const skills = useResource((c) => c.skills())
  const organization = scope.kind === 'organization' ? scope.name : undefined
  const canManage = scope.kind !== 'organization' || manages(scope.role)
  // The skill the form edits, `'new'` for a new one, `null` when the form is closed.
  const [editing, setEditing] = useState<SkillView | 'new' | null>(null)
  const opener = useFocusBack(editing !== null)
  const remove = useConfirm(
    (skill: SkillView) => client.removeSkill(skill.id),
    skills.reload,
    organization,
  )
  const description =
    scope.kind === 'person'
      ? 'A skill teaches your Wicamarades how to do one kind of task. They read it when a task matches its description.'
      : scope.kind === 'organization'
        ? "Skills every member's Wicamarades can use."
        : 'Skills every Wicamarade on this Wica can use.'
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
                  ? 'No skill yet. Write one, or ask a Wicamarade to write one for you: it asks you before saving it.'
                  : `${organization} shares no skill yet.`}
              </Empty>
            )
          return (
            <Rows>
              {shown.map((skill) => (
                <RowItem key={skill.id}>
                  <RowWords>
                    <Row gap={space[2]}>
                      <WebText style={text.cue}>{skill.name}</WebText>
                      {scope.kind === 'person' ? (
                        <Aside>{fromText(skill.owner, account) ?? 'Yours'}</Aside>
                      ) : null}
                    </Row>
                    <WebText style={text.body}>{skill.description}</WebText>
                  </RowWords>
                  {skill.manage && canManage ? (
                    <Row gap={space[1]}>
                      <Button variant="quiet" onClick={() => setEditing(skill)} label="Edit" />
                      {skill.erase === true ? (
                        <Button variant="quiet" onClick={() => remove.ask(skill)} label="Remove" />
                      ) : null}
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
            <Button
              ref={opener}
              variant="primary"
              onClick={() => setEditing('new')}
              label="New skill"
            />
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
        question={`Remove the skill “${remove.asked?.name ?? ''}”? Your Wicamarades can no longer use it.`}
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
  // One that was saved but not shared yet is changed, never saved twice, as the person tries again.
  const [saved, setSaved] = useState(skill)
  const shownFor = saved?.visibility.level === 'organization' ? saved.visibility.organizationId : ''
  const [visibility, setVisibility] = useState(shownFor)
  const changes = useChanges(undefined, props.organization)
  /** What is wrong with a field, said on the field itself. */
  const [wrong, setWrong] = useState<{
    readonly name?: string | undefined
    readonly when?: string | undefined
  }>({})
  const box = useFocusFirstField()
  const sharing = props.account.organizations.filter((o) => manages(o.role))
  // The first field that is wrong takes the cursor, and comes into sight with what to change.
  const [refused, setRefused] = useState(0)
  useEffect(() => {
    if (refused > 0) box.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [refused, box])
  const choosesWho = scope.kind === 'person' && props.account.organizations.length > 0

  const save = async () => {
    if (changes.busy) return
    const trimmed = slugOf(name, 64)
    setName(trimmed)
    const problems = {
      ...(NAME.test(trimmed) ? {} : { name: WRONG_NAME }),
      ...(when.trim() === '' || when.length > 1024
        ? { when: 'Say when to use it, in 1024 characters at most.' }
        : {}),
    }
    setWrong(problems)
    if (Object.keys(problems).length > 0) return setRefused((times) => times + 1)
    const fields = {
      name: trimmed,
      description: when.trim(),
      body,
    }
    const kept = await changes.run(
      () =>
        saved === null
          ? client.addSkill({
              ...fields,
              ...(scope.kind === 'person' ? {} : { owner: ownerOf(scope) }),
            })
          : client.updateSkill(saved.id, fields),
      (failure) =>
        failure._tag === 'NameTaken' ? `You already have a skill named “${trimmed}”.` : null,
    )
    if (kept === null) return
    setSaved(kept)
    if (choosesWho && visibility !== shownFor) {
      const shared = await changes.run(() =>
        shareWithCircle(
          client,
          'skill',
          kept.id,
          visibility === ''
            ? { level: 'private' }
            : { level: 'organization', organizationId: visibility },
        ),
      )
      if (shared === null) return
    }
    await props.onDone()
  }

  return (
    <Panel label={skill === null ? 'New skill' : `Edit ${skill.name}`} box={box}>
      <Heading level={3}>{skill === null ? 'New skill' : `Edit ${skill.name}`}</Heading>
      <TextInput
        label="Name"
        hint="Lowercase letters, digits and dashes, such as weekly-report. A space becomes a dash."
        error={wrong.name}
        value={name}
        maxLength={64}
        onChange={(e) => {
          setName(e.target.value)
          setWrong({ ...wrong, name: undefined })
        }}
        onBlur={() => setName(slugOf(name, 64))}
      />
      <TextArea
        label="When to use it"
        hint="Your Wicamarades read this to decide when to use the skill. 1024 characters at most."
        error={wrong.when}
        value={when}
        maxLength={1024}
        rows={3}
        onChange={(e) => {
          setWhen(e.target.value)
          setWrong({ ...wrong, when: undefined })
        }}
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
        <Button
          variant="primary"
          busy={changes.busy}
          onClick={() => void save()}
          label="Save the skill"
        />
        <Button variant="quiet" onClick={props.onCancel} label="Cancel" />
      </Row>
    </Panel>
  )
}
