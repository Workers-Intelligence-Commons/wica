// Has the messages written while Wica was out of reach leave by themselves (ADR 0105), whichever
// page is open, and says where one was refused.

import { useConnection, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect } from 'react'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { navigate } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { sendUnsent, useWaitingToLeave } from './unsent.ts'

/** The wait before trying again what Wica did not take for now. */
const AGAIN_MS = 10_000

export function SendUnsent(props: { readonly person: string }) {
  const { person } = props
  const t = useWords()
  const client = useWicaClient()
  const connection = useConnection()
  const notice = useNotice()
  const waiting = useWaitingToLeave(person)
  const isReached = connection !== 'lost'
  useEffect(() => {
    if (!isReached || waiting === 0) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let isHere = true
    const go = async () => {
      const sent = await sendUnsent(client, person, ({ room }) =>
        notice({
          text: t('conversation:aMessageWasNotSent'),
          warn: true,
          action: {
            label: t('conversation:seeIt'),
            run: () => navigate({ page: 'conversation', conversationId: room }),
          },
        }),
      )
      if (!isHere) return
      if (sent.end === 'later') timer = setTimeout(() => void go(), AGAIN_MS)
      if (sent.end === 'signed-out') notice({ text: describe(sent.failure), warn: true })
    }
    void go()
    return () => {
      isHere = false
      clearTimeout(timer)
    }
  }, [client, person, isReached, waiting, notice, t])
  return null
}
