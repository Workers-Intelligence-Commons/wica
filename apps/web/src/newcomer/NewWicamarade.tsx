// The room where a new Wicamarade is made (ADR 0074): a crab cut from white paper, with no name and
// no colour, asks the person what they would like it to do, says who it would be, and exists once
// they accept. The room then becomes its own: the person stays where they are, and the crab takes
// its colours (Birth.tsx). Leaving before that makes nothing, and the conversation waits here.

import type { LedConversationView } from '@workers-intelligence-commons/wica-client'
import {
  useAccount,
  useAgents,
  useConversations,
  useModels,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton } from '@workers-intelligence-commons/components'
import { Crab, type State } from '@workers-intelligence-commons/wica-crab'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Conversation } from '../conversation/Conversation.tsx'
import type { Answers, Led } from '../conversation/led.ts'
import { CRAB } from '../conversation/TurnView.tsx'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import { navigate } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { HouseCrab } from '../rooms/HouseCrab.tsx'
import { Room } from '../rooms/Room.tsx'
import { NewAgent } from '../screens/NewAgent.tsx'
import { WorksFor } from '../screens/WorksFor.tsx'
import { TEST_PROVIDER } from '../settings/Models.tsx'
import { manages } from '../settings/tree.ts'
import { offered, ProviderPapers } from '../setup/Setup.tsx'
import { Help, Unread } from '../ui/kit.tsx'
import { classes, WebView } from '../ui/web.ts'
import { sawBorn } from './Birth.tsx'
import { ProposalSheet } from './ProposalSheet.tsx'

/** Who speaks here, as a screen reader hears it and as a sheet names it. */
const NEWCOMER = 'Your new Wicamarade'

/** How long the page waits for the new one in the person's list before it goes to its room anyway. */
const LISTED_MS = 1500

/** The answers Wica wrote with its first question. */
const firstAnswers: Led['answersTo'] = (last): Answers | null => {
  const first = last.meta?.['newcomer'] as { readonly answers?: readonly string[] } | undefined
  return first?.answers === undefined
    ? null
    : { label: 'Answers', choices: first.answers, placeholder: 'Or say it in your own words' }
}

const figure = (state: State) => <Crab blank size={CRAB} state={state} />

export function NewWicamarade(props: {
  /** The conversation the address names; `null` to go on with the one left unfinished, or begin. */
  readonly conversationId: string | null
  /** Who it works for at first: where the person is, `null` for themselves. */
  readonly organizationId: string | null
}) {
  const client = useWicaClient()
  const notice = useNotice()
  const account = useAccount()
  const { agents } = useAgents()
  const { newcomers } = useConversations()
  const [opened, setOpened] = useState<LedConversationView | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  /** The form, and who it starts with: what it holds stays when the conversation moves under it. */
  const [form, setForm] = useState<{ readonly open: boolean; readonly works: string | null }>({
    open: false,
    works: props.organizationId,
  })
  /** The organization the conversation left because the person may not make one for it any more. */
  const [returned, setReturned] = useState<LedConversationView['returned']>(undefined)
  const id = opened?.conversation.id ?? null
  // Its entry in the person's list is live: another page may have moved it.
  const row = newcomers.find((it) => it.id === id)
  const organizationId =
    opened === null
      ? props.organizationId
      : row === undefined
        ? opened.conversation.organizationId
        : row.organizationId
  const models = useModels(organizationId ?? undefined)
  const heard = useMemo(
    () => offered(models, (model) => model.provider.id !== TEST_PROVIDER),
    [models],
  )

  /**
   * Asks Wica for the conversation; `chosen` moves it to who the person just chose. It answers
   * whether the page now says why something was refused before.
   */
  const open = useCallback(
    async (of: string | null, works: string | null, chosen: boolean) => {
      const answer = await client.openNewAgent({
        language: navigator.language,
        ...(of === null ? {} : { of }),
        ...(works === null ? {} : { organizationId: works }),
        ...(chosen ? { chosen } : {}),
      })
      if (!answer.ok) {
        const words = describe(answer.failure)
        if (chosen) notice({ text: words, warn: true })
        else setFailure(words)
        return false
      }
      setFailure(null)
      const { made, conversation } = answer.value
      // It was made while this page was closed or cut: the person goes to its room.
      if (made !== undefined) {
        navigate({ page: 'agent', agentId: made }, { replace: true })
        return true
      }
      setOpened(answer.value)
      setReturned(answer.value.returned)
      // The address names it, so that a page loaded again after the birth finds the room.
      if (conversation.id !== of)
        navigate({ page: 'new-wicamarade', conversationId: conversation.id }, { replace: true })
      return answer.value.returned !== undefined
    },
    [client, notice],
  )
  const first = useRef(false)
  const begin = () => open(props.conversationId, props.organizationId, false)
  useEffect(() => {
    if (first.current) return
    first.current = true
    void begin()
  })

  const made = row?.newcomer?.made ?? null
  const listed = made !== null && agents.some((agent) => agent.id === made)
  useEffect(() => {
    if (made === null) return
    const go = () => {
      sawBorn(made)
      navigate({ page: 'agent', agentId: made }, { replace: true })
    }
    if (listed) return go()
    const timer = setTimeout(go, LISTED_MS)
    return () => clearTimeout(timer)
  }, [made, listed])

  const workFor = (to: string | null) => open(id, to, true)
  // Refused, it asks again who it works for: the person's roles may have changed meanwhile, and the
  // room then says so in place of the refusal.
  const refused = async () => (await open(id, organizationId, false)) && returned === undefined
  const showForm = () => setForm({ open: true, works: organizationId })
  /** Said for as long as the page is open, since who pays is not a passing news. */
  const left =
    returned === undefined ? null : (
      <Help>{`You can no longer make a Wicamarade for ${returned.name ?? 'this organization'}, so this one works for you.`}</Help>
    )
  const worksFor = (
    <WorksFor
      key={returned?.organizationId ?? ''}
      value={organizationId}
      onChange={(to) => void workFor(to)}
      hint="It uses the models of who it works for, and so does this conversation."
    />
  )
  const payer =
    account.state === 'ready'
      ? account.value.organizations.find((o) => o.id === organizationId)
      : undefined
  const reload = () => {
    void models.reload()
    void open(id, organizationId, false)
  }
  return (
    <Room
      title="New Wicamarade"
      crab={null}
      figure={(size) => <Crab blank size={size} state="rest" />}
      {...(id === null ? {} : { roomId: id })}
      views={[]}
      find={false}
      actions={
        // While nobody can answer, the form is the way on, and its button leads the page.
        opened?.talks === false ? null : (
          <Button variant="quiet" onClick={() => showForm()} label="Use a form instead" />
        )
      }
    >
      {opened === null ? (
        failure === null ? (
          <Skeleton lines={4} label="Opening the conversation" />
        ) : (
          <Unread onRetry={begin}>{failure}</Unread>
        )
      ) : (
        <Conversation
          conversation={{ ...opened.conversation, organizationId }}
          models={heard}
          replier={NEWCOMER}
          crab={null}
          placeholder="Write your answer"
          led={{
            figure,
            look: 'wica-newcomer-turn',
            answersTo: firstAnswers,
            note: left,
            before: worksFor,
            folds: true,
            onRefused: refused,
            sheet: (request, said, onShown) =>
              (request.type === 'approval' || request.type === 'wait') &&
              request.tool === 'create_agent' ? (
                <ProposalSheet
                  key={`${request.callId} ${returned?.organizationId ?? ''}`}
                  from={NEWCOMER}
                  conversationId={opened.conversation.id}
                  callId={request.callId}
                  input={request.input}
                  said={said}
                  onShown={onShown}
                  onRefused={refused}
                  organizationId={organizationId}
                  onWorksFor={workFor}
                />
              ) : null,
            instead: opened.talks ? null : (
              <WebView style={classes('wica-newcomer-mute')}>
                <HouseCrab>
                  {payer === undefined
                    ? 'No model can answer yet, so your new Wicamarade cannot talk with you. Connect one below, or make it with the form.'
                    : `${payer.name} has no model that can answer yet, so your new Wicamarade cannot talk with you. You can still make it with the form.`}
                </HouseCrab>
                <WebView style={classes('wica-newcomer-ways')}>
                  <Button variant="primary" onClick={() => showForm()} label="Use the form" />
                  {payer !== undefined && manages(payer.role) ? (
                    <LinkButton
                      look="quiet"
                      to={{
                        page: 'settings',
                        place: {
                          group: 'organization',
                          organizationId: payer.id,
                          section: 'models',
                        },
                      }}
                      label="Connect a model"
                    />
                  ) : null}
                </WebView>
                {payer !== undefined && !manages(payer.role) ? (
                  <Help>{`An admin of ${payer.name} can connect a model for it.`}</Help>
                ) : null}
                {worksFor}
                {payer === undefined ? <ProviderPapers onConnected={reload} /> : null}
              </WebView>
            ),
          }}
        />
      )}
      <NewAgent
        key={form.works ?? ''}
        open={form.open}
        organizationId={form.works}
        onClose={() => setForm({ ...form, open: false })}
        onCreated={(agentId) => navigate({ page: 'agent', agentId }, { replace: true })}
      />
    </Room>
  )
}
