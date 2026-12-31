// A Rename button that becomes a field in its place, with Save and Cancel. Enter saves, Escape
// cancels. `save` answers the problem to show, or `null` once the name is saved.

import { Button, TextInput } from '@workers-intelligence-commons/components'
import { Icon, type IconName } from '@workers-intelligence-commons/icons'
import { useState } from 'react'
import { Pressable } from 'react-native'
import { useWords } from '../language/i18n.ts'
import { IconButton } from './IconButton.tsx'
import { Failure, Row } from './kit.tsx'
import { classes, WebText } from './web.ts'

export function Rename(props: {
  /** What the field holds, such as "Name of the agent". */
  readonly label: string
  readonly value: string
  readonly maxLength?: number
  readonly save: (name: string) => Promise<string | null>
  /** Draws the button as a pencil, with these words as its tooltip, such as in a room's wall. */
  readonly icon?: string
  /** Draws the button as a row of a menu, with these words, such as in a room's menu. */
  readonly row?: boolean
  /** The icon of the menu row, when it is not a pencil: the row then names a new thing. */
  readonly glyph?: IconName
}) {
  const t = useWords()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(props.value)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const start = () => {
    setName(props.value)
    setFailure(null)
    setEditing(true)
  }
  if (!editing && props.row === true)
    return (
      <Pressable role="button" onPress={start} style={classes('wic-menu-item wic-focus')}>
        <Icon name={props.glyph ?? 'pencil-simple'} size={16} />
        <WebText>{props.icon ?? t('common:rename')}</WebText>
      </Pressable>
    )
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
        label={t('common:rename')}
      />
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
      <Button
        variant="ink"
        busy={busy}
        disabled={name.trim() === ''}
        onClick={() => void submit()}
        label={t('common:save')}
      />
      <Button variant="quiet" onClick={() => setEditing(false)} label={t('common:cancel')} />
      {failure ? <Failure>{failure}</Failure> : null}
    </Row>
  )
}
