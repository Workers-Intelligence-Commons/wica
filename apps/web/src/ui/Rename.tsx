// A Rename button that becomes a field in its place, with Save and Cancel. Enter saves, Escape
// cancels. `save` answers the problem to show, or `null` once the name is saved.

import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { IconButton } from './IconButton.tsx'
import { Failure, Row } from './kit.tsx'

export function Rename(props: {
  /** What the field holds, such as "Name of the agent". */
  readonly label: string
  readonly value: string
  readonly maxLength?: number
  readonly save: (name: string) => Promise<string | null>
  /** Draws the button as a pencil, with these words as its tooltip, such as in a room's wall. */
  readonly icon?: string
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(props.value)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const start = () => {
    setName(props.value)
    setFailure(null)
    setEditing(true)
  }
  if (!editing && props.icon !== undefined)
    return <IconButton icon="pencil-simple" tip="down" label={props.icon} onPress={start} />
  if (!editing)
    return (
      <Button
        variant="quiet"
        onClick={() => {
          setName(props.value)
          setFailure(null)
          setEditing(true)
        }}
      >
        Rename
      </Button>
    )

  const submit = async () => {
    const trimmed = name.trim()
    if (busy || trimmed === '') return
    if (trimmed === props.value) return setEditing(false)
    setBusy(true)
    const problem = await props.save(trimmed)
    setBusy(false)
    setFailure(problem)
    if (problem === null) setEditing(false)
  }

  return (
    <Row gap={8}>
      <TextInput
        label={props.label}
        value={name}
        maxLength={props.maxLength ?? 200}
        autoFocus
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setEditing(false)
          if (e.key !== 'Enter') return
          e.preventDefault()
          void submit()
        }}
      />
      <Button variant="ink" disabled={busy || name.trim() === ''} onClick={() => void submit()}>
        Save
      </Button>
      <Button variant="quiet" onClick={() => setEditing(false)}>
        Cancel
      </Button>
      {failure ? <Failure>{failure}</Failure> : null}
    </Row>
  )
}
