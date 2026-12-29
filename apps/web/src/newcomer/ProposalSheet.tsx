// The sheet on which the crab with no name says who it would be (ADR 0074): its name, which the
// person may change, who it works for, its Connectors and its folder, which the crab chose and the
// person may change too, and one button that makes it. Nothing exists before that button.

import {
  Button,
  Question as Sheet,
  Skeleton,
  TextInput,
} from '@workers-intelligence-commons/components'
import type { SendBody } from '@workers-intelligence-commons/wica-client/api'
import {
  useAccount,
  useAction,
  useAgents,
  useChannels,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { useEffect, useRef, useState } from 'react'
import { reveal } from '../conversation/in-sight.ts'
import { editsOf, keepEdits } from '../conversation/kept.ts'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { useNotice } from '../notices.tsx'
import { usable } from '../rooms/gift.ts'
import { ConnectorBoxes, useConnectorList } from '../screens/AgentConnectors.tsx'
import { WorksFor } from '../screens/WorksFor.tsx'
import { startsWorkFor } from '../settings/tree.ts'
import { foldersOf } from '../shell/arranged.ts'
import { useBusy } from '../ui/busy.ts'
import { Choice, P, Paragraphs, Stack, Unread } from '../ui/kit.tsx'
import { text } from '../ui/theme.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { changesOf, placeWords, proposalOf } from './proposal.ts'

/** What the crab reads when the person presses the button that refuses. */
// no translation: a model reads it.
const NOT_THIS = 'They want something else, and did not say what.'

export function ProposalSheet(props: {
  readonly from: string
  readonly conversationId: string
  readonly callId: string
  readonly input: unknown
  /** What the crab said of itself as it asked, in the person's language. */
  readonly said: string | null
  readonly organizationId: string | null
  /** Hears what this shows, with what the person changed, which a sentence of theirs answers. */
  readonly onShown: (answers: SendBody['answers'] | null) => void
  /** Hears that Wica refused the answer, and answers whether the page now says why. */
  readonly onRefused: () => Promise<boolean>
  /** Moves the conversation, and so the Wicamarade to be, to who it works for. */
  readonly onWorksFor: (organizationId: string | null) => Promise<unknown>
}) {
  const t = useWords()
  const { organizationId } = props
  const client = useWicaClient()
  const decide = useAction(client.decide)
  const notice = useNotice()
  const account = useAccount()
  const { agents } = useAgents()
  const { channels } = useChannels()
  const list = useConnectorList()
  const busy = useBusy<'yes' | 'no' | 'works'>()
  const [proposed] = useState(() => proposalOf(props.input))
  const [edited, setWanted] = useState(() =>
    proposalOf({
      ...(props.input as object | null),
      ...editsOf(props.conversationId, props.callId),
    }),
  )
  const [open, setOpen] = useState(false)
  // Once Wica took the answer, the sheet waits for the conversation to show it.
  const [given, setGiven] = useState<'yes' | 'no' | null>(null)
  // The details make the sheet taller: what they opened comes into view.
  const body = useRef<unknown>(null)
  useEffect(() => {
    if (open) reveal((body.current as HTMLElement | null)?.closest('.wic-question'), false)
  }, [open])
  const { failure } = decide
  const refused = useRef(props.onRefused)
  refused.current = props.onRefused
  useEffect(() => {
    if (!failure) return
    void refused.current().then((said) => {
      if (!said) notice({ text: describe(failure), warn: true })
    })
  }, [failure, notice])

  const connectors =
    list.state === 'ready'
      ? list.value.connectors.filter((c) => usable(c) || proposed.connectors.includes(c.id))
      : []
  // A tool removed meanwhile cannot be shown, so it is not given either.
  const wanted =
    list.state === 'ready'
      ? {
          ...edited,
          connectors: edited.connectors.filter((id) => connectors.some((c) => c.id === id)),
        }
      : edited
  const name = wanted.name.trim()
  // No two of a person's have one name, whoever each works for.
  const taken = agents.some((a) => a.name.trim().toLowerCase() === name.toLowerCase())
  const changes = changesOf(proposed, name === '' ? { ...wanted, name: proposed.name } : wanted)
  const { callId, conversationId, input, onShown } = props
  const said = changes === null ? null : JSON.stringify(changes)
  useEffect(() => {
    const shown = { input, organizationId }
    onShown({ callId, shown, ...(said === null ? {} : { changes: JSON.parse(said) }) })
    return () => onShown(null)
  }, [callId, input, organizationId, onShown, said])
  useEffect(() => {
    if (given === null) keepEdits(conversationId, callId, said === null ? null : JSON.parse(said))
  }, [conversationId, callId, given, said])
  const organizations = account.state === 'ready' ? account.value.organizations : []
  const tools = connectors.filter((c) => wanted.connectors.includes(c.id)).map((c) => c.name)
  const folders = [
    ...new Set([
      ...foldersOf([...agents, ...channels], organizationId),
      ...[proposed.folder, wanted.folder].filter((folder) => folder !== ''),
    ]),
  ]
  const answer = (key: 'yes' | 'no', decision: Parameters<typeof client.decide>[1]['decision']) =>
    void busy.run(key, async () => {
      const decided = await decide.run(props.conversationId, { callId: props.callId, decision })
      if (!decided.ok) return
      setGiven(key)
      keepEdits(conversationId, callId, null)
    })
  const accept = () => {
    if (busy.any || given !== null || name === '' || taken || !whole) return
    const shown = { input, organizationId }
    answer('yes', { answer: 'allow', shown, ...(changes === null ? {} : { changes }) })
  }
  const waits = busy.any || given !== null
  // The person accepts what they read: who pays and every tool are on the sheet, or nothing is.
  const whole =
    account.state === 'ready' && (list.state === 'ready' || wanted.connectors.length === 0)
  const lost = account.state === 'failed' ? account : list.state === 'failed' ? list : null
  const worksFor =
    organizationId === null
      ? organizations.some((o) => startsWorkFor(o.role))
        ? t('setup:you')
        : null
      : (organizations.find((o) => o.id === organizationId)?.name ?? t('setup:lostOrganization'))
  return (
    <Sheet
      from={props.from}
      question={props.said ?? t('setup:shall', { name: proposed.name })}
      onSubmit={(event) => {
        event.preventDefault()
        accept()
      }}
      actions={
        <>
          <Button
            type="submit"
            variant="primary"
            busy={busy.on('yes') || given === 'yes'}
            disabled={
              (waits && !busy.on('yes') && given !== 'yes') || name === '' || taken || !whole
            }
            label={t('setup:yes')}
          />
          <Button
            busy={busy.on('no') || given === 'no'}
            disabled={waits && !busy.on('no') && given !== 'no'}
            onClick={() =>
              answer('no', {
                answer: 'deny',
                reason:
                  // no translation: a model reads it.
                  said === null ? NOT_THIS : `${NOT_THIS} On the sheet, they had changed ${said}.`,
              })
            }
            label={t('setup:notQuite')}
          />
          <Button
            variant="quiet"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            label={open ? t('setup:less') : t('setup:details')}
          />
        </>
      }
    >
      <WebView ref={body as never} style={classes('wica-proposal')}>
        <TextInput
          label={t('common:name')}
          value={wanted.name}
          maxLength={200}
          error={taken ? t('setup:nameTaken', { name }) : undefined}
          onChange={(e) => setWanted({ ...wanted, name: e.target.value })}
        />
        {whole ? null : lost === null ? (
          <Skeleton lines={1} label={t('setup:loadingTools')} />
        ) : (
          <Unread onRetry={lost.reload}>{describe(lost.failure)}</Unread>
        )}
        {!whole ? null : connectors.length > 0 || worksFor !== null || wanted.folder !== '' ? (
          <P>{placeWords(worksFor, tools, wanted.folder)}</P>
        ) : null}
        {open ? (
          <>
            {wanted.context === '' ? null : (
              <Stack gap={0}>
                <WebText style={text.cue}>{t('setup:knows')}</WebText>
                <Paragraphs text={wanted.context} />
              </Stack>
            )}
            <WorksFor
              value={organizationId}
              onChange={(to) => void busy.run('works', () => props.onWorksFor(to))}
              hint={t('setup:worksForHint')}
            />
            {list.state === 'failed' ? (
              whole ? (
                <Unread onRetry={list.reload}>{describe(list.failure)}</Unread>
              ) : null
            ) : (
              <Stack gap={0}>
                <WebText style={text.cue}>{t('setup:tools')}</WebText>
                <ConnectorBoxes
                  connectors={connectors}
                  chosen={new Set(wanted.connectors)}
                  onChange={(next) => setWanted({ ...wanted, connectors: [...next] })}
                />
              </Stack>
            )}
            {folders.length === 0 ? null : (
              <Choice
                label={t('setup:folder')}
                options={[
                  { value: '', label: t('setup:noFolder') },
                  ...folders.map((folder) => ({ value: folder, label: folder })),
                ]}
                value={wanted.folder}
                onChange={(folder) => setWanted({ ...wanted, folder })}
              />
            )}
          </>
        ) : null}
      </WebView>
    </Sheet>
  )
}
