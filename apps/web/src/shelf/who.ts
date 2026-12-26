// Who wrote or changed a thing of the shelf, in the words the person reads.

import type { ThingWriter } from '@workers-intelligence-commons/wica-client/api'
import { useAgents, useSession } from '@workers-intelligence-commons/wica-react'
import { useCallback } from 'react'

export function useWriterName(): (by: ThingWriter) => string {
  const { nameOf } = useAgents()
  const session = useSession()
  const me =
    session.state === 'ready' && session.session.kind === 'person' ? session.session.personId : null
  return useCallback(
    (by) =>
      by.kind === 'agent'
        ? (nameOf(by.id) ?? 'A Wicamarade')
        : by.id === me
          ? 'You'
          : 'Someone else',
    [nameOf, me],
  )
}
