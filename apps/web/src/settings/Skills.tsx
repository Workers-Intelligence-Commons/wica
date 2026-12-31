// Skills (agentskills.io): instructions agents load when a task matches their description. The
// same section serves the person, who also sees what is shared with them (ADR 0028), an
// organization and this Wica.

import type { AccountView, SkillView } from '@workers-intelligence-commons/wica-client'
import type { ListedAgentView } from '@workers-intelligence-commons/wica-client/api'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextArea, TextInput } from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import { say, useWords } from '../language/i18n.ts'
import {
  Aside,
  Choice,
  Empty,
  Failure,
  Heading,
  P,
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
import { handleOf, usePeople } from '../people/people.ts'
import { usesNow } from '../rooms/gift.ts'
import { LinkButton } from '../Link.tsx'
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
const wrongName = () => say('settings:wrongName')

export function Skills(props: { readonly scope: Scope; readonly account: AccountView }) {
  const t = useWords()
  const { scope, account } = props
  const client = useWicaClient()
  const skills = useResource((c) => c.skills())
  const agents = useResource((c) => c.listAgents())
  const { personOf } = usePeople()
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
      ? t('settings:skillsYours')
      : scope.kind === 'organization'
        ? t('settings:skillsOrganization')
        : t('settings:skillsWica')
  return (
    <Stack>
      <Description>{description}</Description>
      <Loaded
        resource={skills}
        label={
          scope.kind === 'person'
            ? t('settings:skillsLoading')
            : scope.kind === 'organization'
              ? t('settings:skillsLoadingOf', { name: scope.name })
              : t('settings:skillsLoadingHere')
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
                  ? t('settings:noSkill')
                  : t('settings:noSkillShared', { organization: organization ?? '' })}
              </Empty>
            )
          return (
            <Rows>
              {shown.map((skill) => {
                const other = otherOf(skill, account)
                return (
                  <RowItem key={skill.id}>
                    <RowWords>
                      <Row gap={space[2]}>
                        <WebText style={text.cue}>{skill.name}</WebText>
                        {scope.kind === 'person' ? (
                          <Aside>
                            {other !== null
                              ? t('settings:skillFrom', { who: handleOf(personOf(other)) })
                              : (fromText(skill.owner, account) ?? t('settings:yoursAlone'))}
                          </Aside>
                        ) : null}
                      </Row>
                      <WebText style={text.body}>{skill.description}</WebText>
                      {scope.kind === 'person' && other !== null && agents.state === 'ready' ? (
                        <GivenTo skill={skill} agents={agents.value.agents} />
                      ) : null}
                    </RowWords>
                    {skill.manage && canManage ? (
                      <Row gap={space[1]}>
                        <Button
                          variant="quiet"
                          onClick={() => setEditing(skill)}
                          label={t('settings:edit')}
                        />
                        {skill.erase === true ? (
                          <Button
                            variant="quiet"
                            onClick={() => remove.ask(skill)}
                            label={t('settings:remove')}
                          />
                        ) : null}
                      </Row>
                    ) : null}
                  </RowItem>
                )
              })}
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
              label={t('settings:newSkill')}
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
        title={t('settings:removeSkill')}
        question={t('settings:removeSkillAsk', { name: remove.asked?.name ?? '' })}
      />
    </Stack>
  )
}

/** Who wrote it, when it is someone else than the person. */
const otherOf = ({ owner }: SkillView, { id }: AccountView): string | null =>
  owner.kind === 'person' && owner.id !== id ? owner.id : null

/**
 * Which Wicamarades the person gave the skill to, or that it waits to be given, and those that go on
 * with the text they accepted while a new one waits (ADR 0082).
 */
function GivenTo(props: {
  readonly skill: SkillView
  readonly agents: readonly ListedAgentView[]
}) {
  const t = useWords()
  const { id } = props.skill
  const using = props.agents.filter((agent) => usesNow(agent, 'skill', id, true))
  const names = using.map(({ name }) => name)
  const behind = using.filter(({ newSkillTexts }) => newSkillTexts?.includes(id))
  return (
    <>
      <P>
        {names.length === 0
          ? t('settings:skillWaits')
          : t('settings:skillGivenTo', { names: names.join(', ') })}
      </P>
      {behind.length === 0 ? null : (
        <P>{t('settings:skillNewText', { names: behind.map(({ name }) => name).join(', ') })}</P>
      )}
      <Row>
        <LinkButton
          look="quiet"
          to={{
            page: 'settings',
            place: { group: 'you', section: 'wicamarades' },
            ...(behind[0] === undefined ? {} : { agentId: behind[0].id, skillId: id }),
          }}
          label={t(behind.length === 0 ? 'settings:chooseWho' : 'settings:readNewText')}
        />
      </Row>
    </>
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
  const t = useWords()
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
      ...(NAME.test(trimmed) ? {} : { name: wrongName() }),
      ...(when.trim() === '' || when.length > 1024 ? { when: t('settings:whenWrong') } : {}),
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
        failure._tag === 'NameTaken' ? t('settings:skillTaken', { name: trimmed }) : null,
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
    <Panel
      label={
        skill === null ? t('settings:newSkill') : t('settings:editSkill', { name: skill.name })
      }
      box={box}
    >
      <Heading level={3}>
        {skill === null ? t('settings:newSkill') : t('settings:editSkill', { name: skill.name })}
      </Heading>
      <TextInput
        label={t('settings:name')}
        hint={t('settings:skillNameHint')}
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
        label={t('settings:when')}
        hint={t('settings:whenHint')}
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
        label={t('settings:instructions')}
        hint={t('settings:inMarkdown')}
        value={body}
        rows={10}
        onChange={(e) => setBody(e.target.value)}
      />
      {choosesWho ? (
        <Choice
          label={t('settings:whoCanUse')}
          options={[
            { value: '', label: t('settings:onlyYou') },
            ...sharing.map((o) => ({
              value: o.id,
              label: t('settings:membersOf', { name: o.name }),
            })),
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
          label={t('settings:saveSkill')}
        />
        <Button variant="quiet" onClick={props.onCancel} label={t('common:cancel')} />
      </Row>
    </Panel>
  )
}
