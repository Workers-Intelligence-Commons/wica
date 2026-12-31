// What waits for the person, answered where it shows: the same sheet in the room and in the hall, and
// in the hall alone for a program the person connected, which has no room.

import {
  type PermissionPlace,
  type RequestView,
  type Wait,
  waitIn,
} from '@workers-intelligence-commons/wica-client'
import { FormPlace, forgetForm } from './form.ts'
import {
  useAction,
  useAgents,
  useResource,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { useEffect, useMemo, useState } from 'react'
import { say, shownLanguage, useWords } from '../language/i18n.ts'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { SignInWindow } from '../settings/Models.tsx'
import { asksFor } from './another.ts'
import { useShowOnce } from './Once.tsx'
import { useYoloReload } from '../rooms/yolo.tsx'
import { YoloWarning } from '../settings/Permissions.tsx'
import { lastingWords, samePlace } from '../settings/permission-words.ts'
import { YOUR_TITLES } from '../settings/tree.ts'
import { Question as Sheet } from '@workers-intelligence-commons/components'
import {
  Approval,
  type Asker,
  AskUser,
  type CallDecision,
  ServerQuestionSheet,
  WaitSheet,
} from './Question.tsx'
import { toolAsk } from './tool-label.ts'
import { Help } from '../ui/kit.tsx'
import type { Request } from './view.ts'

type ModelSignIn = Extract<Wait, { for: 'model-sign-in' }>

/** How Wica names a Wicamarade's conversation as the caller of what it keeps. */
const AGENT_CALLER = 'agent:'

/** The window of a provider's sign-in, over the sheet that asked for it. */
function ModelSignInWindow(props: { readonly wait: ModelSignIn; readonly onClose: () => void }) {
  const { wait, onClose } = props
  const { owner } = wait
  const access = useResource((client) => client.modelAccess(owner))
  const notice = useNotice()
  const provider =
    access.state === 'ready'
      ? access.value.providers.find((p) => p.id === wait.provider)
      : undefined
  useEffect(() => {
    if (access.state !== 'failed') return
    notice({ text: describe(access.failure), warn: true })
    onClose()
  }, [access, notice, onClose])
  return provider === undefined || access.state !== 'ready' ? null : (
    <SignInWindow
      provider={provider}
      notice={access.value.notice}
      owner={owner}
      onClose={onClose}
    />
  )
}

/**
 * The names of what a call gives by its identifier, which nobody reads: those Wica sends with the
 * call it keeps, and the person's Wicamarades, whom a tool of another kind may name too.
 */
function useNames(kept: RequestView | undefined): Readonly<Record<string, string>> {
  const { agents } = useAgents()
  return useMemo(
    () => ({ ...Object.fromEntries(agents.map((a) => [a.id, a.name])), ...kept?.names }),
    [kept, agents],
  )
}

/** The call as Wica keeps it while it waits, and whether Wica is still being asked for it. */
function useKept(conversationId: string, callId: string) {
  const waiting = useResource((c) => c.requests(), callId)
  const kept =
    waiting.state === 'ready'
      ? waiting.value.requests.find(
          (it) => it.caller === `${AGENT_CALLER}${conversationId}` && it.callId === callId,
        )
      : undefined
  return { kept, loading: waiting.state === 'loading' }
}

/** Where what the person fills in for a call is kept, by who asks and the call. */
export const formPlace = (caller: string, callId: string) => `${caller} ${callId}`

/** A call kept by Wica, of a Wicamarade or a program, with everything it may wait for. */
function KeptCall(props: {
  readonly from: string
  readonly call: Pick<RequestView, 'caller' | 'callId' | 'input' | 'wait'> & {
    readonly tool: string
  }
  readonly kept: RequestView | undefined
  readonly asker?: Asker
  readonly onAnswered?: () => void
}) {
  const { call, from } = props
  // Shown again when the language changes.
  useWords()
  const client = useWicaClient()
  const answer = useAction(client.answerRequest)
  const signIn = useAction(client.signInConnector)
  const notice = useNotice()
  const showOnce = useShowOnce()
  const [modelSignIn, setModelSignIn] = useState<ModelSignIn | null>(null)
  const names = useNames(props.kept)
  const failure = answer.failure ?? signIn.failure
  const whole = () => client.waitingRequest(call.caller, call.callId)
  // An answer that did not reach Wica says so; the sheet stays, to answer again.
  useEffect(() => {
    if (failure) notice({ text: describe(failure), warn: true })
  }, [failure, notice])
  return (
    <FormPlace value={formPlace(call.caller, call.callId)}>
      <WaitSheet
        from={asksFor(from, props.kept?.askedBy)}
        tool={call.tool}
        input={call.input}
        names={names}
        {...(props.asker ? { asker: props.asker } : {})}
        whole={whole}
        wait={waitIn(shownLanguage(), call.wait)}
        onSignIn={async (connectorId, accountId, suite) => {
          const started = await signIn.run(connectorId, accountId, suite)
          if (started.ok) location.assign(started.value.url)
        }}
        onModelSignIn={setModelSignIn}
        onAnswer={async (given) => {
          const answered = await answer.run({ caller: call.caller, callId: call.callId, ...given })
          if (!answered.ok) {
            // It waits no more, so it leaves what waits as an answered one does.
            if (answered.failure._tag === 'ProposalEnded') props.onAnswered?.()
            return
          }
          forgetForm(formPlace(call.caller, call.callId))
          showOnce(answered.value.secret)
          props.onAnswered?.()
        }}
      />
      {modelSignIn ? (
        <ModelSignInWindow
          wait={modelSignIn}
          onClose={() => {
            setModelSignIn(null)
            props.onAnswered?.()
          }}
        />
      ) : null}
    </FormPlace>
  )
}

/** A call of a program the person connected, or of a check a Wicamarade set. */
export function ProgramSheet(props: {
  readonly request: RequestView
  readonly onAnswered: () => void
}) {
  const { request } = props
  return (
    <KeptCall
      from={programAsks(request)}
      asker={request.check ? 'Wicamarade' : 'program'}
      call={{ ...request, tool: request.service }}
      kept={request}
      onAnswered={props.onAnswered}
    />
  )
}

/** Who asks: a program, by the name it was connected under, or a Wicamarade, for what it checks. */
export const programAsks = (request: RequestView) =>
  request.check
    ? say('conversation:asksYouToCheck', { agent: request.check.agent, note: request.check.note })
    : say('conversation:asksYou', { program: request.program ?? say('conversation:aProgram') })

/** A call that waits for the person's agreement, which the conversation alone shows as asked. */
function Agreement(props: {
  readonly conversationId: string
  readonly from: string
  readonly request: Extract<Request, { type: 'approval' }>
}) {
  const t = useWords()

  const { conversationId, from, request } = props
  const client = useWicaClient()
  const decide = useAction(client.decide)
  const notice = useNotice()
  const showOnce = useShowOnce()
  // Wica keeps the call, and says whether a change of what is allowed goes with it.
  const { kept, loading } = useKept(conversationId, request.callId)
  const names = useNames(kept)
  const setPermission = useAction(client.setPermission)
  const reloadYolo = useYoloReload()
  const [warning, setWarning] = useState(false)
  const failure = decide.failure ?? setPermission.failure
  useEffect(() => {
    if (failure) notice({ text: describe(failure), warn: true })
  }, [failure, notice])
  const decided = async (decision: CallDecision) => {
    const done = await decide.run(conversationId, { callId: request.callId, decision })
    if (!done.ok) return
    forgetForm(formPlace(`${AGENT_CALLER}${conversationId}`, request.callId))
    // What was agreed may be a change of permission.
    reloadYolo()
    showOnce(done.value.secret)
  }
  // Wica says what the person would let go ahead so that the next call like this one does not ask,
  // and nothing when an answer they do not choose would still ask.
  const lasting = useResource(
    (c) => c.lastingPermission(conversationId, request.callId),
    request.callId,
  )
  const { allow: yolo = null, refuse: no = null } = lasting.state === 'ready' ? lasting.value : {}
  const named = lastingWords(request.tool)
  const always = async (on: PermissionPlace, lasts: 'yolo' | 'no') => {
    const before = await client.permissions({ level: 'person' })
    const answered = before.ok
      ? before.value.permissions.find((it) => samePlace(it.on, on))?.answer
      : undefined
    const set = await setPermission.run({ level: 'person' }, { ...on, answer: lasts })
    setWarning(false)
    if (!set.ok) return
    reloadYolo()
    // no translation: the model reads it.
    await decided(lasts === 'yolo' ? { answer: 'allow' } : { answer: 'deny', reason: 'Refused.' })
    // The answer outlives this call, so the person is told it now holds and where it is kept, and
    // can take back exactly this one at once.
    notice({
      text: t('conversation:isNowOnForYourWicamarades', {
        named,
        answer: lasts === 'yolo' ? 'YOLO' : say('conversation:no'),
        permissions: YOUR_TITLES.permissions,
      }),
      action: {
        label: t('common:undo'),
        run: async () => {
          const undone = await client.setPermission(
            { level: 'person' },
            {
              ...on,
              answer: answered ?? 'above',
            },
          )
          if (!undone.ok) notice({ text: describe(undone.failure), warn: true })
          reloadYolo()
        },
      },
    })
  }
  return (
    <>
      <Approval
        from={asksFor(from, lasting.state === 'ready' ? lasting.value.askedBy : kept?.askedBy)}
        tool={request.tool}
        input={request.input}
        names={names}
        whole={() =>
          kept === undefined
            ? client.waitingCall(conversationId, request.callId)
            : client.waitingRequest(kept.caller, kept.callId)
        }
        unsure={loading || lasting.state === 'loading'}
        joint={kept?.wait.for === 'agreement' ? kept.wait.joint : undefined}
        lasting={
          yolo === null && no === null
            ? undefined
            : {
                named,
                onAllow:
                  yolo === null
                    ? undefined
                    : lasting.state === 'ready' && !lasting.value.warned
                      ? async () => setWarning(true)
                      : () => always(yolo, 'yolo'),
                onRefuse: no === null ? undefined : () => always(no, 'no'),
              }
        }
        onDecide={decided}
      />
      <YoloWarning
        open={warning}
        busy={setPermission.pending > 0}
        onConfirm={() => void (yolo && always(yolo, 'yolo'))}
        onCancel={() => setWarning(false)}
      />
    </>
  )
}

/** A call that waits in the room for more than an agreement, such as a sign-in or a key. */
function AgentCall(props: {
  readonly conversationId: string
  readonly from: string
  readonly request: Extract<Request, { type: 'wait' }>
}) {
  const { request } = props
  const { kept } = useKept(props.conversationId, request.callId)
  return (
    <KeptCall
      from={props.from}
      kept={kept}
      call={{ ...request, caller: `${AGENT_CALLER}${props.conversationId}` }}
    />
  )
}

type Asked = {
  readonly conversationId: string
  /** Who asks, as the tape of the sheet says it. */
  readonly from: string
  readonly request: Request
}

export function RequestSheet(props: Asked) {
  const place = formPlace(`${AGENT_CALLER}${props.conversationId}`, props.request.callId)
  return (
    <FormPlace value={place}>
      <Asks {...props} place={place} />
    </FormPlace>
  )
}

function Asks(props: Asked & { readonly place: string }) {
  const client = useWicaClient()
  const answer = useAction(client.answer)
  const answerTool = useAction(client.answerTool)
  const notice = useNotice()
  const failure = answer.failure ?? answerTool.failure
  useEffect(() => {
    if (failure) notice({ text: describe(failure), warn: true })
  }, [failure, notice])
  const { conversationId: id, from, request } = props
  const { callId } = request
  switch (request.type) {
    case 'approval':
      return <Agreement conversationId={id} from={from} request={request} />
    case 'question':
      return (
        <AskUser
          from={from}
          input={request.input}
          onAnswer={async (given) => {
            if ((await answer.run(id, { callId, answer: given })).ok) forgetForm(props.place)
          }}
        />
      )
    case 'server-question':
      return (
        <ServerQuestionSheet
          from={from}
          question={request.question}
          onAnswer={async (given) => {
            if ((await answerTool.run(id, { callId, answer: given })).ok) forgetForm(props.place)
          }}
        />
      )
    case 'wait':
      return <AgentCall conversationId={id} from={from} request={request} />
  }
}

/**
 * A request seen by someone who may not answer it, such as a Viewer: what it asks, to read, and
 * who answers. It offers nothing Wica would refuse, and it does not count as waiting for them.
 */
export function ReadOnlyRequest(props: {
  readonly replier: string
  readonly request: Request
  /** Who answers it, such as "an admin of Acme". */
  readonly who: string
}) {
  const t = useWords()

  const { request } = props
  return (
    <Sheet
      from={say('conversation:waits', { who: props.replier })}
      question={waitsFor(props.replier, props.who)}
    >
      {request.type === 'approval' || request.type === 'wait' ? (
        <Help>
          {toolAsk(request.tool, request.type === 'approval' ? request.input : undefined)}
        </Help>
      ) : request.type === 'question' ? (
        <Help>{t('conversation:itAsks', { question: request.input.question })}</Help>
      ) : (
        Object.entries(request.question.requests).map(([key, { message }]) => (
          <Help key={key}>{t('conversation:itAsks', { question: message })}</Help>
        ))
      )}
    </Sheet>
  )
}

/** The sentence of a request that someone else answers. */
export const waitsFor = (replier: string, who: string) =>
  say('conversation:waitsFor22', { replier, who })
