// What Wicamarades and programs may do without asking (ADR 0084), at each level: this Wica's, an
// organization's, the person's, a Wicamarade's and a program's. Each line takes one of three answers
// or leaves it to the level above, and says what that gives. What most people set is one press
// away; the actions one by one are folded.

import type {
  PermissionChoice,
  PermissionLevelAt,
  PermissionsView,
  PermissionView,
} from '@workers-intelligence-commons/wica-client/api'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useWords } from '../language/i18n.ts'
import { sourceWords } from '../conversation/tool-label.ts'
import { useYoloReload } from '../rooms/yolo.tsx'
import { useToolsUsed } from '../rooms/watch.tsx'
import { Choice, Empty, Failure, Heading, Help, P, Row, RowItem, Rows, Stack } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { WebView } from '../ui/web.ts'
import { Description, Fold, Loaded, useChanges } from './frame.tsx'
import {
  aboveWords,
  actionsMet,
  actionWords,
  ANSWER_WORDS,
  heldBackWords,
  isMachineTool,
  linesOf,
  stricterWords,
  wicaLines,
} from './permission-words.ts'

/**
 * What the person answers when they connect a program or create a key (ADR 0056): whether it sends
 * messages and sets timers without asking each time. Nothing is chosen ahead.
 */
export function Unasked(props: {
  readonly value: 'allow' | 'pending' | null
  readonly onChange: (value: 'allow' | 'pending') => void
  readonly disabled?: boolean
}) {
  const t = useWords()
  return (
    <Choice
      label={t('settings:unasked')}
      hint={t('settings:unaskedHint')}
      options={[
        { value: 'pending', label: t('settings:unaskedAsk') },
        { value: 'allow', label: t('settings:unaskedAllow') },
      ]}
      {...props}
    />
  )
}

/** The person's own answers. */
export function YourPermissions() {
  const t = useWords()
  return <PermissionsEditor at={{ level: 'person' }} description={t('settings:yours')} />
}

/** This Wica's answers, which its administrators set for everyone. */
export function InstancePermissions() {
  const t = useWords()
  return <PermissionsEditor at={{ level: 'instance' }} description={t('settings:ofWica')} />
}

/** An organization's answers, which its admins set for the work done for it. */
export function OrganizationPermissions(props: { readonly organizationId: string }) {
  const t = useWords()
  return (
    <PermissionsEditor
      at={{ level: 'organization', id: props.organizationId }}
      description={t('settings:ofOrganization')}
    />
  )
}

/** A Wicamarade's own answers. */
export function AgentPermissions(props: { readonly agentId: string; readonly name: string }) {
  const t = useWords()
  return (
    <PermissionsEditor
      at={{ level: 'agent', id: props.agentId }}
      description={t('settings:ofMate', { name: props.name })}
    />
  )
}

/** What a program the person connected does without asking. */
export function ProgramPermissions(props: { readonly program: string; readonly name: string }) {
  const t = useWords()
  return (
    <PermissionsEditor
      at={{ level: 'program', id: props.program }}
      description={t('settings:ofProgram', { name: props.name })}
      first={['send_to_conversation', 'set_agent_timer']}
    />
  )
}

type Answered = PermissionChoice | 'above'
type Asked = {
  readonly view: PermissionView
  readonly answer: Answered
  /** Whether the stricter answers of the level go too, for a YOLO on everything. */
  readonly alone?: true
}

/** Names the removal of the stricter answers while it runs. */
const ALONE = 'alone'

const keyOf = ({ on }: PermissionView) => JSON.stringify([on.service, on.machine, on.action])

/** What YOLO means, which Wica says the first time a person turns it on. */
export function YoloWarning(props: {
  readonly open: boolean
  readonly busy?: boolean
  readonly failure?: string | null
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  const t = useWords()
  return (
    <Dialog
      open={props.open}
      onClose={props.onCancel}
      title={t('settings:yoloTitle')}
      closeLabel={t('common:close')}
    >
      <View style={styles.window}>
        <P>{t('settings:yoloWhat')}</P>
        <P>{t('settings:yoloStill')}</P>
        <Failure>{props.failure ?? null}</Failure>
        <Row gap={space[2]}>
          <Button
            variant="primary"
            busy={props.busy ?? false}
            onClick={props.onConfirm}
            label={t('settings:yoloOn')}
          />
          <Button variant="quiet" onClick={props.onCancel} label={t('common:cancel')} />
        </Row>
      </View>
    </Dialog>
  )
}

/** The answers of one level. */
function PermissionsEditor(props: {
  readonly at: PermissionLevelAt
  readonly description: string
  /** The actions shown before the folds, where they are what the person came for. */
  readonly first?: readonly string[]
}) {
  const t = useWords()
  const { at } = props
  const client = useWicaClient()
  const read = useResource((c) => c.permissions(at), JSON.stringify(at))
  const [saved, setSaved] = useState<PermissionsView | null>(null)
  const changes = useChanges()
  const reloadYolo = useYoloReload()
  const [warning, setWarning] = useState<Asked | null>(null)
  const set = async ({ view, answer, alone }: Asked) => {
    const done = await changes.run(
      () => client.setPermission(at, { ...view.on, answer, ...(alone ? { alone } : {}) }),
      undefined,
      alone ? ALONE : `${keyOf(view)}:${answer}`,
    )
    if (done === null) return
    setSaved(done)
    setWarning(null)
    reloadYolo()
  }
  return (
    <Stack>
      <Description>{props.description}</Description>
      <Loaded resource={read} label={t('settings:permissionsLoading')}>
        {(loaded) => {
          const now = saved ?? loaded
          return (
            <>
              <Failure>{warning === null ? changes.failure : null}</Failure>
              <Lines
                at={at}
                now={now}
                first={props.first ?? []}
                busyWith={(view) =>
                  (['no', 'ask', 'yolo', 'above'] as const).find((it) =>
                    changes.on(`${keyOf(view)}:${it}`),
                  )
                }
                busy={changes.busy}
                removing={changes.on(ALONE)}
                onAnswer={(asked) =>
                  asked.answer === 'yolo' && !now.warned ? setWarning(asked) : void set(asked)
                }
              />
            </>
          )
        }}
      </Loaded>
      <YoloWarning
        open={warning !== null}
        busy={changes.busy}
        failure={changes.failure}
        onConfirm={() => (warning === null ? undefined : void set(warning))}
        onCancel={() => setWarning(null)}
      />
    </Stack>
  )
}

type Setting = {
  readonly at: PermissionLevelAt
  readonly busy: boolean
  readonly busyWith: (view: PermissionView) => Answered | undefined
  readonly onAnswer: (asked: Asked) => void
}

function Lines(
  props: Setting & {
    readonly now: PermissionsView
    readonly first: readonly string[]
    readonly removing: boolean
  },
) {
  const t = useWords()
  const { now, first, removing, ...setting } = props
  const { permissions } = now
  const connectors = useResource((client) => client.connectors())
  const used = useToolsUsed()
  const everything = permissions.find(({ on }) => Object.keys(on).length === 0)
  const services = permissions.filter(
    ({ on }) => on.service !== undefined && on.action === undefined,
  )
  const machines = permissions.filter(
    ({ on }) => on.machine !== undefined && on.action === undefined,
  )
  const onMachines = permissions.flatMap(({ on }) =>
    on.action !== undefined && isMachineTool(on.action) ? [on.action] : [],
  )
  const metAt = (service: string | undefined) => {
    const all = connectors.state === 'ready' ? connectors.value.connectors : []
    const found = all.find(({ id }) => id === service)
    return found === undefined ? [] : actionsMet(found, used)
  }
  const own = wicaLines(permissions)
  const ahead = own.filter(({ on }) => first.includes(on.action ?? ''))
  return (
    <>
      <Rows>
        {everything === undefined ? null : (
          <Line {...setting} view={everything} title={t('settings:everything')} />
        )}
        {everything?.answer === 'yolo' && now.stricter > 0 ? (
          <Stricter
            count={now.stricter}
            busy={removing}
            disabled={setting.busy}
            onRemove={() => setting.onAnswer({ view: everything, answer: 'yolo', alone: true })}
          />
        ) : null}
        {ahead.map((view) => (
          <Line {...setting} key={keyOf(view)} view={view} title={actionWords(view.on.action!)} />
        ))}
      </Rows>
      {services.length === 0 ? null : (
        <Places
          {...setting}
          title={t('settings:services')}
          places={services}
          linesAt={(place) => linesOf(place, metAt(place.on.service), permissions)}
        />
      )}
      {machines.length === 0 ? null : (
        <Places
          {...setting}
          title={t('settings:permissionMachines')}
          places={machines}
          linesAt={(place) => linesOf(place, onMachines, permissions)}
        />
      )}
      <Fold title={t('settings:inWica')} more>
        <OneByOne
          {...setting}
          lines={own.filter((view) => !ahead.includes(view))}
          alwaysAsked={now.alwaysAsked}
        />
      </Fold>
    </>
  )
}

/** What a YOLO for everything leaves as it is, with the one press that removes it. */
function Stricter(props: {
  readonly count: number
  readonly busy: boolean
  readonly disabled: boolean
  readonly onRemove: () => void
}) {
  const { says, remove } = stricterWords(props.count)
  return (
    <RowItem>
      <WebView role="status" style={styles.place}>
        <P>{says}</P>
        <Row>
          <Button
            busy={props.busy}
            disabled={props.disabled}
            onClick={props.onRemove}
            label={remove}
          />
        </Row>
      </WebView>
    </RowItem>
  )
}

/** The services or the machines, each with its answer and, folded, its actions one by one. */
function Places(
  props: Setting & {
    readonly title: string
    readonly places: readonly PermissionView[]
    readonly linesAt: (place: PermissionView) => readonly PermissionView[]
  },
) {
  const t = useWords()
  const { title, places, linesAt, ...setting } = props
  return (
    <Stack gap={space[2]}>
      <Heading level={3}>{title}</Heading>
      <Rows>
        {places.map((place) => {
          const name = place.name === null ? t('settings:gone') : sourceWords(place.name)
          const lines = linesAt(place)
          return (
            <RowItem key={keyOf(place)}>
              <View style={styles.place}>
                <Answers {...setting} view={place} title={name} />
                {lines.length === 0 ? null : (
                  <Fold title={t('settings:oneByOne', { name })} more>
                    <Rows>
                      {lines.map((view) => (
                        <Line
                          {...setting}
                          key={keyOf(view)}
                          view={view}
                          title={actionWords(view.on.action ?? '')}
                        />
                      ))}
                    </Rows>
                  </Fold>
                )}
              </View>
            </RowItem>
          )
        })}
      </Rows>
    </Stack>
  )
}

/** How many lines show before the person looks for one by its words. */
const SHOWN = 12

function OneByOne(
  props: Setting & {
    readonly lines: readonly PermissionView[]
    readonly alwaysAsked: readonly string[]
  },
) {
  const t = useWords()
  const { lines, alwaysAsked, ...setting } = props
  const [sought, setSought] = useState('')
  const [all, setAll] = useState(false)
  const words = sought.trim().toLowerCase().split(/\s+/u)
  const found = lines.filter(({ on }) => {
    const title = actionWords(on.action ?? '').toLowerCase()
    return words.every((word) => title.includes(word))
  })
  const shown = all || sought.trim() !== '' ? found : found.slice(0, SHOWN)
  return (
    <Stack>
      <Help>{t('settings:proposes')}</Help>
      <TextInput
        label={t('settings:findAction')}
        hint={t('settings:findActionHint')}
        value={sought}
        onChange={(e) => setSought(e.target.value)}
      />
      {found.length === 0 ? <Empty>{t('settings:noAction')}</Empty> : null}
      <Rows>
        {shown.map((view) => {
          const action = view.on.action ?? ''
          return alwaysAsked.includes(action) ? (
            <RowItem key={keyOf(view)}>
              <View style={styles.place}>
                <P>{actionWords(action)}</P>
                <Help>{t('settings:alwaysAsks')}</Help>
              </View>
            </RowItem>
          ) : (
            <Line {...setting} key={keyOf(view)} view={view} title={actionWords(action)} />
          )
        })}
      </Rows>
      {shown.length < found.length ? (
        <Row>
          <Button
            variant="quiet"
            onClick={() => setAll(true)}
            label={t('settings:showAll', { all: found.length })}
          />
        </Row>
      ) : null}
    </Stack>
  )
}

function Line(props: Setting & { readonly view: PermissionView; readonly title: string }) {
  return (
    <RowItem>
      <Answers {...props} />
    </RowItem>
  )
}

/** One line: what it is about, and the four answers. */
function Answers(props: Setting & { readonly view: PermissionView; readonly title: string }) {
  const { view, title, at } = props
  const heldBack = heldBackWords(view, at.level)
  return (
    <View style={styles.line}>
      <Choice<Answered>
        label={title}
        value={view.answer ?? 'above'}
        disabled={props.busy}
        busyWith={props.busyWith(view)}
        onChange={(answer) => props.onAnswer({ view, answer })}
        options={[
          ...(['no', 'ask', 'yolo'] as const).map((value) => ({
            value,
            label: ANSWER_WORDS[value],
          })),
          { value: 'above', label: aboveWords(view, at.level) },
        ]}
      />
      {heldBack === null ? null : <Help>{heldBack}</Help>}
    </View>
  )
}

const styles = StyleSheet.create({
  window: { gap: space[4], minWidth: 280, maxWidth: 560 },
  place: { flex: 1, gap: space[2], minWidth: 0 },
  line: { flexShrink: 1, gap: space[1], minWidth: 0 },
})
