// Has the messages written while Wica was out of reach leave by themselves (ADR 0105), whichever
// page is open, and says where one was refused.

import { useConnection, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect } from 'react'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { navigate } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { sendWaiting } from './unsent.ts'

export function SendUnsent(props: { readonly person: string }) {
  const { person } = props
  const t = useWords()
  const client = useWicaClient()
  const connection = useConnection()
  const notice = useNotice()
  const isReached = connection !== 'lost'
  useEffect(() => {
    if (!isReached) return
    return sendWaiting({
      client,
      person,
      onRefused: ({ room }) =>
        notice({
          text: t('conversation:aMessageWasNotSent'),
          warn: true,
          action: {
            label: t('conversation:seeIt'),
            run: () => navigate({ page: 'conversation', conversationId: room }),
          },
        }),
      onSignedOut: (failure) => notice({ text: describe(failure), warn: true }),
    })
  }, [client, person, isReached, notice, t])
  return null
}
