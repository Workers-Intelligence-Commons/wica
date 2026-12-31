// What waits for the person, on the sheet that answers it: the same under a Wicamarade's door in the
// hall, folded in a line of it, and in the stories.

import type { AgentRow } from '@workers-intelligence-commons/wica-client'
import { useAction, useModels, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect } from 'react'
import { useWords } from '../language/i18n.ts'
import { FailureSheet } from '../conversation/FailureSheet.tsx'
import { ProgramSheet, RequestSheet } from '../conversation/RequestSheet.tsx'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import { useNotice } from '../notices.tsx'
import { HeldSheet } from '../screens/Held.tsx'
import { AccountRequestSheet } from '../people/AccountRequestSheet.tsx'
import { ContactSheet } from '../people/ContactSheet.tsx'
import { useBanks } from '../spending/banks.ts'
import { CreditSheet } from '../spending/CreditSheet.tsx'
import { usePeople } from '../people/people.ts'
import { AskedBy } from './AskedBy.tsx'
import { StepSheet } from './Errand.tsx'
import { asksWords, type FromSomeone, type Story } from './waiting.ts'
import { useProgramRequests } from './watch.tsx'

export function WaitingSheet(props: {
  readonly waiting: Exclude<Story, { kind: 'result' } | Extract<FromSomeone, { kind: 'given' }>>
}) {
  const { waiting } = props
  const programs = useProgramRequests()
  const { asks } = usePeople()
  const banks = useBanks()
  switch (waiting.kind) {
    case 'contact':
      return <ContactSheet person={waiting.person} others={asks.length - 1} />
    case 'credit':
      return <CreditSheet asked={waiting.asked} onDone={banks.reload} />
    case 'account':
      return <AccountRequestSheet request={waiting.request} />
    case 'held':
      return <HeldSheet id={waiting.channel.id} members={waiting.channel.members} />
    case 'step':
      return <StepSheet waiting={waiting} />
    case 'failure':
      return <StoppedAgent agent={waiting.agent} failure={waiting.failure} />
    case 'program':
      return <ProgramSheet request={waiting.request} onAnswered={programs.reload} />
    case 'request':
      return (
        <>
          <RequestSheet
            conversationId={waiting.seat?.conversationId ?? waiting.agent.id}
            from={asksWords(waiting)}
            request={waiting.request}
          />
          {waiting.seat?.channel === null ? (
            <AskedBy
              conversationId={waiting.seat.conversationId}
              request={waiting.request}
              name={waiting.agent.name}
            />
          ) : null}
        </>
      )
  }
}

/**
 * A Wicamarade stopped on a failure: what happened in daily words, and the one action that fixes
 * it, such as fixing a refused key in Settings, which resuming alone cannot.
 */
function StoppedAgent(props: { readonly agent: AgentRow; readonly failure: string }) {
  const t = useWords()
  const client = useWicaClient()
  const resume = useAction(client.resume)
  const notice = useNotice()
  const models = useModels(props.agent.organizationId ?? undefined, props.agent.id)
  useEffect(() => {
    if (resume.failure) notice({ text: describe(resume.failure), warn: true })
  }, [resume.failure, notice])
  const { agent } = props
  return (
    <FailureSheet
      room={agent.id}
      who={agent.name}
      failure={props.failure}
      models={models.state === 'ready' ? models.value : null}
      model={agent.model}
      organizationId={agent.organizationId}
      busy={resume.pending > 0}
      onResume={() => void resume.run(agent.id)}
    >
      <LinkButton
        look="quiet"
        to={{ page: 'agent', agentId: agent.id }}
        label={t('hall:goIntoItsRoom')}
      />
    </FailureSheet>
  )
}
