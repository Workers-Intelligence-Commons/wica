// What a Wicamarade may use besides its tools (ADR 0040): the machines, skills and model accesses
// its person chooses for it among those the person may use, and what it does without asking. They
// sit in Settings, under its name, and a press gives one or takes it back. A Wicamarade that was
// given nothing of a kind uses all of that kind its person may use, but for a skill someone else wrote:
// that one waits, and its whole text shows before the button that gives it. A new text
// waits the same way, while the Wicamarade goes on with the one the person accepted (ADR 0082).

import type { GrantKind } from '@workers-intelligence-commons/wica-client'
import type { GrantableSkillView } from '@workers-intelligence-commons/wica-client/api'
import { Icon } from '@workers-intelligence-commons/icons'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { Pressable } from 'react-native'
import { useWords } from '../language/i18n.ts'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { AgentPermissions } from '../settings/Permissions.tsx'
import { handleOf } from '../people/people.ts'
import { Panel } from '../settings/frame.tsx'
import { useFocusBack, useFocusWhenOpen } from '../ui/focus.ts'
import { Heading, Help, P, Row, Unread } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { usesNow } from './gift.ts'
import type { Receiver } from './Tools.tsx'

const KINDS = [
  { kind: 'machine', list: 'machines', title: 'rooms:machines' },
  { kind: 'skill', list: 'skills', title: 'rooms:skills' },
  { kind: 'model', list: 'models', title: 'rooms:models' },
] as const

/** The machines, skills and models of a Wicamarade, and what it does without asking. */
export function AgentResources(props: {
  readonly receiver: Receiver
  /** The skill whose waiting text shows from the start. */
  readonly reads?: string | null
}) {
  const t = useWords()
  const { receiver } = props
  const client = useWicaClient()
  const notice = useNotice()
  const options = useResource((c) => c.agentResources(receiver.id), receiver.id)
  const agent = useResource((c) => c.agent(receiver.id), receiver.id)
  const [reading, setReading] = useState(props.reads ?? null)
  // The one read last takes the focus back, given or not.
  const [last, setLast] = useState(props.reads ?? null)
  const opener = useFocusBack(reading !== null)
  const [busy, setBusy] = useState(false)
  const press = async (kind: GrantKind, id: string, take: boolean, version?: string) => {
    const saved = take
      ? await client.takeFromAgent(receiver.id, kind, id)
      : await client.giveToAgent(receiver.id, kind, id, version)
    if (saved.ok) {
      void agent.reload()
      return true
    }
    notice({ text: describe(saved.failure), warn: true })
    // The skill got another text while the person read: the newest shows in its place.
    if (saved.failure._tag === 'Changed') await options.reload()
    return false
  }
  const settle = async (id: string, take: boolean, version?: string) => {
    setBusy(true)
    if (await press('skill', id, take, version)) setReading(null)
    setBusy(false)
  }
  if (options.state === 'loading' || agent.state === 'loading')
    return <Skeleton lines={1} label={t('rooms:loadingMayUse')} />
  if (options.state === 'failed')
    return <Unread onRetry={options.reload}>{describe(options.failure)}</Unread>
  if (agent.state === 'failed')
    return <Unread onRetry={agent.reload}>{describe(agent.failure)}</Unread>
  const view = agent.value
  const hasNewText = (id: string) => view.newSkillTexts?.includes(id) === true
  return (
    <WebView role="region" aria-label={t('rooms:mayUse')} style={classes('wica-tray')}>
      <WebText style={classes('wica-tray-hint')}>
        {t('rooms:mayUseHint', { name: receiver.name })}
      </WebText>
      {KINDS.map(({ kind, list, title }) => {
        const all: readonly GrantableSkillView[] = options.value[list]
        if (all.length === 0) return null
        const read =
          kind === 'skill'
            ? all.find(
                ({ id }) => id === reading && (hasNewText(id) || !usesNow(view, kind, id, true)),
              )
            : undefined
        return (
          <WebView key={kind} role="group" aria-label={t(title)}>
            <WebText style={classes('wica-tray-hint')}>{t(title)}</WebText>
            <WebView role="list" style={classes('wica-tray-tags')}>
              {all.map((resource) => {
                const { id, name, shared } = resource
                const on = usesNow(view, kind, id, shared !== undefined)
                const waits = shared !== undefined && !on
                const newer = shared !== undefined && on && hasNewText(id)
                const reads = waits || newer
                const who = shared === undefined ? '' : handleOf(shared.by)
                return (
                  <WebView key={id} role="listitem">
                    <Pressable
                      ref={id === last ? (opener as never) : undefined}
                      role="button"
                      {...(reads ? { 'aria-expanded': id === reading } : { 'aria-pressed': on })}
                      aria-label={
                        newer
                          ? t('rooms:pressToReadNew', { tool: name, name: receiver.name })
                          : on
                            ? t('rooms:pressToTake', { tool: name, name: receiver.name })
                            : waits
                              ? t('rooms:pressToRead', { tool: name, who })
                              : t('rooms:pressToGive', { tool: name, name: receiver.name })
                      }
                      onPress={() => {
                        if (!reads) return void press(kind, id, on)
                        setLast(id)
                        setReading(id === reading ? null : id)
                      }}
                      style={classes(`wica-tool wic-focus${on ? ' wica-tool-on' : ''}`)}
                    >
                      <Icon name={on ? 'check' : 'plus'} size={16} />
                      <WebText style={classes('wica-tool-name')}>
                        {newer
                          ? t('rooms:hasNewText', { tool: name })
                          : waits
                            ? t('rooms:waitsFrom', { tool: name, who })
                            : name}
                      </WebText>
                    </Pressable>
                  </WebView>
                )
              })}
            </WebView>
            {read?.shared === undefined ? null : (
              <SkillToGive
                key={`${read.id} ${read.shared.version}`}
                skill={read}
                shared={read.shared}
                to={receiver.name}
                newer={hasNewText(read.id)}
                busy={busy}
                onGive={() => void settle(read.id, false, read.shared?.version)}
                onTake={() => void settle(read.id, true)}
                onClose={() => setReading(null)}
              />
            )}
          </WebView>
        )
      })}
      <AgentPermissions agentId={receiver.id} name={receiver.name} />
    </WebView>
  )
}

/** A skill someone else wrote, whole, then the button that gives it, or accepts its new text. */
function SkillToGive(props: {
  readonly skill: GrantableSkillView
  readonly shared: NonNullable<GrantableSkillView['shared']>
  readonly to: string
  /** The Wicamarade has it, and goes on with the text accepted before. */
  readonly newer: boolean
  readonly busy: boolean
  readonly onGive: () => void
  readonly onTake: () => void
  readonly onClose: () => void
}) {
  const t = useWords()
  const { skill, shared, to, newer } = props
  const top = useFocusWhenOpen<HTMLElement>(true)
  return (
    <WebView style={{ marginTop: space[3] }}>
      <Panel label={t(newer ? 'rooms:skillToAccept' : 'rooms:skillToGive', { tool: skill.name })}>
        <WebView ref={top as never} tabIndex={-1}>
          <Heading level={3}>{skill.name}</Heading>
        </WebView>
        <P>
          {newer
            ? t('rooms:skillHasNewText', { name: to })
            : t('rooms:skillWrittenBy', { who: handleOf(shared.by), name: to })}
        </P>
        <Help>{t('rooms:skillUsedWhen')}</Help>
        <WebText style={classes('wica-gifted')} selectable>
          {shared.description}
        </WebText>
        <Help>{t('rooms:skillText')}</Help>
        <WebText style={classes('wica-gifted')} selectable>
          {shared.body}
        </WebText>
        <Row>
          <Button
            variant="primary"
            busy={props.busy}
            onClick={props.onGive}
            label={t(newer ? 'rooms:acceptSkill' : 'rooms:giveSkill')}
          />
          {newer ? (
            <Button
              variant="quiet"
              disabled={props.busy}
              onClick={props.onTake}
              label={t('rooms:takeSkillBack')}
            />
          ) : null}
          <Button variant="quiet" onClick={props.onClose} label={t('common:cancel')} />
        </Row>
      </Panel>
    </WebView>
  )
}
