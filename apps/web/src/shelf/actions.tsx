// What the shelf and a thing open on it both do: change something and say why Wica refused, take a
// thing off with the way back, and ask for a name.

import { TextInput } from '@workers-intelligence-commons/components'
import type { ClientResult } from '@workers-intelligence-commons/wica-client'
import type { ThingView } from '@workers-intelligence-commons/wica-client/api'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useRef, useState } from 'react'
import { describe } from '../failures.ts'
import { shelf as en } from '../language/en/shelf.ts'
import { shelf as fr } from '../language/fr/shelf.ts'
import { say } from '../language/i18n.ts'
import { useNotice } from '../notices.tsx'

/** The name of a text until the person gives it one, or leaves it with a first line. */
export const unnamed = () => say('shelf:newText')

/** Whether nobody named a text yet, whatever the language it was made in. */
export const isUnnamed = (name: string) => name === en.newText || name === fr.newText

/** Runs a change of the shelf, and says in a toast why Wica refused it. */
export function useChange() {
  const notice = useNotice()
  return async <A,>(change: ClientResult<A>): Promise<A | null> => {
    const answer = await change
    if (answer.ok) return answer.value
    notice({ text: describe(answer.failure), warn: true })
    return null
  }
}

/** Takes a thing off the shelf, with a toast that puts it back in one press. */
export function useTakeOff() {
  const client = useWicaClient()
  const change = useChange()
  const notice = useNotice()
  return async (thing: ThingView) => {
    const answer = await client.takeOffShelf(thing.id)
    if (!answer.ok) return void notice({ text: describe(answer.failure), warn: true })
    notice({
      text: say('shelf:wentOff', { name: thing.name }),
      action: { label: say('shelf:putBack'), run: () => change(client.putBackOnShelf(thing.id)) },
    })
  }
}

/** A field for a name, which Enter keeps and Escape leaves as it was. */
export function NameField(props: {
  readonly label: string
  readonly value: string
  readonly placeholder?: string
  /** The name, or `null` when it stays as it was. */
  readonly onDone: (name: string | null) => void
}) {
  const [name, setName] = useState(props.value)
  const over = useRef(false)
  const done = (kept: boolean) => {
    if (over.current) return
    over.current = true
    const words = name.trim()
    props.onDone(kept && words !== '' && words !== props.value ? words : null)
  }
  return (
    <TextInput
      label={props.label}
      className="wica-bare-field"
      placeholder={props.placeholder}
      value={name}
      maxLength={120}
      autoFocus
      onFocus={(event) => event.target.select()}
      onChange={(event) => setName(event.target.value)}
      onBlur={() => done(true)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') done(true)
        if (event.key !== 'Escape') return
        event.stopPropagation()
        done(false)
      }}
    />
  )
}
