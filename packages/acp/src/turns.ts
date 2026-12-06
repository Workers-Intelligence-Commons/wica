// Which editor sessions have an input in progress. A call to the editor's tools comes from the
// hub with no session attached, so it goes to the one session the person is waiting on.

import type { AcpSessions } from '@workers-intelligence-commons/acp'

export type Turns = {
  /** The sessions whose input is in progress now. */
  readonly current: () => readonly string[]
}

/** `sessions`, unchanged, and the sessions whose `send` is being followed. */
export function followTurns(sessions: AcpSessions): {
  readonly sessions: AcpSessions
  readonly turns: Turns
} {
  const running = new Map<string, number>()
  const enter = (id: string) => running.set(id, (running.get(id) ?? 0) + 1)
  const leave = (id: string) => {
    const left = (running.get(id) ?? 1) - 1
    if (left === 0) running.delete(id)
    else running.set(id, left)
  }
  return {
    turns: { current: () => [...running.keys()] },
    sessions: {
      replay: (id) => sessions.replay(id),
      send: (id, input) => ({
        [Symbol.asyncIterator]() {
          const events = sessions.send(id, input)[Symbol.asyncIterator]()
          let open = true
          enter(id)
          const close = () => {
            if (open) leave(id)
            open = false
          }
          return {
            async next() {
              try {
                const next = await events.next()
                // `final` and `failed` end the input, even when the reader stops there.
                if (next.done || next.value.type === 'final' || next.value.type === 'failed')
                  close()
                return next
              } catch (error) {
                close()
                throw error
              }
            },
            async return(value?: unknown) {
              close()
              return (await events.return?.(value)) ?? { done: true, value: undefined }
            },
          }
        },
      }),
    },
  }
}
