// The hooks of model access (ADR 0022): the models the composer offers, the providers a settings
// page connects at one level, and a provider's sign-in as it goes.

import type {
  ClientFailure,
  ModelAccessOwner,
  ModelAccessView,
  ModelSignInEvent,
  ModelSignInPrompt,
  ModelsView,
  Result,
} from '@workers-intelligence-commons/wica-client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useWicaClient } from './context.ts'

export type Loaded<A> = {
  /** The last answer, `null` until the first one arrives. */
  readonly value: A | null
  /** The failure of the last load, `null` when it succeeded. */
  readonly failure: ClientFailure | null
  /** Loads again, as after a change. */
  readonly reload: () => void
}

/** A read of the client, loaded when `key` changes and again on `reload`. */
function useLoaded<A>(load: () => Promise<Result<A, ClientFailure>>, key: string): Loaded<A> {
  const [value, setValue] = useState<A | null>(null)
  const [failure, setFailure] = useState<ClientFailure | null>(null)
  const [round, setRound] = useState(0)
  const latest = useRef(load)
  latest.current = load
  useEffect(() => {
    let current = true
    void latest.current().then((result) => {
      if (!current) return
      if (result.ok) {
        setValue(result.value)
        setFailure(null)
      } else setFailure(result.failure)
    })
    return () => {
      current = false
    }
  }, [key, round])
  const reload = useCallback(() => setRound((n) => n + 1), [])
  return { value, failure, reload }
}

const ownerKey = (owner: ModelAccessOwner | undefined) =>
  owner === undefined || owner.kind === 'person'
    ? 'person'
    : owner.kind === 'organization'
      ? `organization:${owner.id}`
      : 'instance'

/**
 * The models the composer offers: those the person's access reaches, or with `organizationId` the
 * access of the organization the agent spends for, then the instance's, then the Test provider's.
 */
export function useModels(organizationId?: string): Loaded<ModelsView> {
  const client = useWicaClient()
  return useLoaded(() => client.models(organizationId), `${client.url}|${organizationId ?? ''}`)
}

/** The providers at one level of access, the person's by default, with the notice to show. */
export function useModelAccess(owner?: ModelAccessOwner): Loaded<ModelAccessView> {
  const client = useWicaClient()
  return useLoaded(() => client.modelAccess(owner), `${client.url}|${ownerKey(owner)}`)
}

export type ModelSignInState = {
  /** `running` from the start until `done` or `failed`. */
  readonly status: 'idle' | 'running' | 'done' | 'failed'
  /** The events so far, in order. */
  readonly events: readonly ModelSignInEvent[]
  /** What the sign-in waits for the person to answer, `null` when it waits for nothing. */
  readonly prompt: ModelSignInPrompt | null
  /** The failure of the last start or answer, `null` when it succeeded. */
  readonly failure: ClientFailure | null
  /** Starts the sign-in of `provider`; a sign-in that runs ends first. */
  readonly start: (provider: string) => void
  /** Answers the prompt: the text, or the `id` of the chosen option. */
  readonly answer: (text: string) => Promise<void>
  /** Ends the sign-in that runs. */
  readonly cancel: () => void
}

/** A provider's sign-in at one level of access, the person's by default. */
export function useModelSignIn(owner?: ModelAccessOwner): ModelSignInState {
  const client = useWicaClient()
  const [status, setStatus] = useState<ModelSignInState['status']>('idle')
  const [events, setEvents] = useState<readonly ModelSignInEvent[]>([])
  const [prompt, setPrompt] = useState<ModelSignInPrompt | null>(null)
  const [failure, setFailure] = useState<ClientFailure | null>(null)
  const running = useRef<AbortController | null>(null)
  const signInId = useRef<string | null>(null)
  const ownerRef = useRef(owner)
  ownerRef.current = owner

  const cancel = useCallback(() => {
    running.current?.abort()
    running.current = null
  }, [])
  useEffect(() => cancel, [cancel])

  const start = useCallback(
    (provider: string) => {
      cancel()
      const controller = new AbortController()
      running.current = controller
      signInId.current = null
      setStatus('running')
      setEvents([])
      setPrompt(null)
      setFailure(null)
      void (async () => {
        const started = await client.signInModel(provider, ownerRef.current, controller.signal)
        if (controller.signal.aborted) return
        if (!started.ok) {
          setFailure(started.failure)
          setStatus('failed')
          return
        }
        try {
          for await (const event of started.value) {
            if (controller.signal.aborted) return
            if (event.type === 'started') signInId.current = event.signInId
            setEvents((before) => [...before, event])
            setPrompt(event.type === 'prompt' ? event.prompt : null)
            if (event.type === 'done') setStatus('done')
            if (event.type === 'failed') setStatus('failed')
          }
        } catch (cause) {
          if (controller.signal.aborted) return
          setFailure({ _tag: 'NetworkFailed', cause })
          setStatus('failed')
        }
      })()
    },
    [client, cancel],
  )

  const answer = useCallback(
    async (text: string) => {
      const id = signInId.current
      if (id === null) return
      const answered = await client.answerModelSignIn(id, text)
      setFailure(answered.ok ? null : answered.failure)
      if (answered.ok) setPrompt(null)
    },
    [client],
  )

  return { status, events, prompt, failure, start, answer, cancel }
}
