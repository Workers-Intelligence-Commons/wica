// The engine: it runs the Wica the application asks for, says how it goes, and asks the person,
// through the application, what the settings of this computer leave to them.

import type { Answer } from '@workers-intelligence-commons/wica-machine'
import { causeOf } from '@workers-intelligence-commons/wica-machine/programs'
import type { Engine, EngineOutput } from './engine.ts'
import { runElsewhere } from './elsewhere.ts'
import { runHere } from './here.ts'
import type { FromEngine, OfferChange, Question, ToEngine } from './port.ts'

/** Why a change of what this computer offers did not happen, in the person's words. */
function problemOf(failure: {
  readonly _tag: string
  readonly path?: string
  readonly real?: string
}) {
  switch (failure._tag) {
    case 'NotAFolder':
      return 'No folder is there any more.'
    case 'LinkedFolder':
      return `This folder leads to another one. Choose that one instead: ${failure.real}`
    case 'DeniedFolder':
      return 'This folder is never opened, because Wica keeps its own files there or your settings say so.'
    case 'AccountUnknown':
      return 'The system does not say which account Wica runs under.'
    default:
      return `Your settings could not be changed. Check the file ${failure.path}.`
  }
}

export type Port = {
  readonly send: (message: FromEngine) => void
  readonly receive: (each: (message: ToEngine) => void) => void
}

export function runEngine(port: Port, exit: () => void): void {
  const { send } = port
  const asked = new Map<string, (answer: Answer | null) => void>()
  const question = (summary: string, always: Question['always'], never: Question['never']) =>
    new Promise<Answer | null>((resolve) => {
      const id = crypto.randomUUID()
      asked.set(id, resolve)
      send({ t: 'question', question: { id, summary, always, never } })
    })
  const out: EngineOutput = {
    log: (line) => send({ t: 'log', line }),
    ready: (at) => send({ t: 'ready', ...at }),
    link: (link, machineId) => send({ t: 'link', link, machineId }),
    offer: (offer) => send({ t: 'offer', offer }),
    notify: (message) => send({ t: 'notify', message }),
    questions: {
      confirm: async ({ summary }) => {
        const answer = await question(summary, [], [])
        return answer === 'once' || answer === 'always'
      },
      ask: ({ summary, always, never }) => question(summary, always, never),
    },
  }
  let engine: Engine | null = null
  let starting: Promise<unknown> = Promise.resolve()

  const change = async (it: OfferChange): Promise<string | null> => {
    const offer = engine?.offer() ?? null
    if (offer === null) return 'This computer is not connected to Wica yet.'
    const done = await (it.kind === 'open-folder'
      ? offer.openFolder(it.path, it.write)
      : it.kind === 'close-folder'
        ? offer.closeFolder(it.path)
        : it.kind === 'shell'
          ? offer.setShell(it.open)
          : offer.setComputer(it.computer))
    out.offer(offer.view())
    return done.ok ? null : problemOf(done.failure)
  }

  port.receive((message) => {
    switch (message.t) {
      case 'start': {
        const { config } = message
        const { wica } = config
        starting = (
          wica.kind === 'here'
            ? runHere({ ...config, wica }, out)
            : runElsewhere({ ...config, wica }, out)
        ).then((started) => {
          if (started.ok) engine = started.value
          else send({ t: 'failed', failure: started.failure })
        })
        starting.catch((cause: unknown) => {
          out.log(`Wica could not start: ${causeOf(cause)}`)
          exit()
        })
        return
      }
      case 'answer': {
        asked.get(message.id)?.(message.answer)
        asked.delete(message.id)
        return
      }
      case 'change':
        void change(message.change).then((problem) =>
          send({ t: 'changed', id: message.id, problem }),
        )
        return
      case 'pair':
        engine?.pair()
        return
      case 'stop':
        void starting
          .then(() => engine?.stop())
          .catch(() => undefined)
          .then(() => {
            send({ t: 'stopped' })
            exit()
          })
    }
  })
}
