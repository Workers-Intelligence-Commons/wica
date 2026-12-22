import type { ConnectionStatus } from '@workers-intelligence-commons/wica-client'
import { useSyncExternalStore } from 'react'
import { useWicaClient } from './context.ts'

/** Whether Wica answers, for a place that tells the person when it does not. */
export function useConnection(): ConnectionStatus {
  const { connection } = useWicaClient()
  return useSyncExternalStore(connection.subscribe, connection.status, connection.status)
}
