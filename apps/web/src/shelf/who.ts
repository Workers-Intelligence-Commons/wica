// Who wrote or changed a thing of the shelf, in the words the person reads.

import type { ThingWriter } from '@workers-intelligence-commons/wica-client/api'
import { useAgents, useSession } from '@workers-intelligence-commons/wica-react'
import { useCallback } from 'react'
import { useWords } from '../language/i18n.ts'

export function useWriterName(): (by: ThingWriter) => string {
  const t = useWords()
  const { nameOf } = useAgents()
  const session = useSession()
  const me =
    session.state === 'ready' && session.session.kind === 'person' ? session.session.personId : null
  return useCallback(
    (by) =>
      by.kind === 'agent'
        ? (nameOf(by.id) ?? t('shelf:aWicamarade'))
        : by.id === me
          ? t('common:you')
          : t('shelf:someoneElse'),
    [nameOf, me, t],
  )
}
