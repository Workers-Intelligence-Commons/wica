// The buttons of the person (ADR 0100): a request they often make, sent at one press, which the
// same place takes back for a few seconds. At the bottom of the message field of its room, and in
// the hall when no story waits, where each stands beside the crab it writes to.

import type { ButtonView } from '@workers-intelligence-commons/wica-client'
import { Button, Dialog, TextArea, TextInput } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useWords } from '../language/i18n.ts'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { useRooms } from '../people/people.ts'
import { Avatar } from '../rooms/Avatar.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Empty } from '../ui/kit.tsx'
import { replaced } from '../ui/replaced.ts'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { press, readButtons, takeBack, useButtons, usePresses } from './own.ts'

/** How many buttons show before the person asks for the others. */
const SHOWN = 4

/** Sends the request of a button as the person's own message, and says it when Wica did not take it. */
export function useSendRequest() {
  const client = useWicaClient()
  const notice = useNotice()
  return async ({ conversation, text }: ButtonView) => {
    const sent = await client.send(conversation, { parts: [{ type: 'text', text }] })
    if (!sent.ok) notice({ text: describe(sent.failure), warn: true })
  }
}

function OwnButton(props: {
  readonly button: ButtonView
  /** The name of the room it writes to, where the place does not say it. */
  readonly to?: { readonly name: string; readonly crab: boolean }
  readonly onSend: (button: ButtonView) => unknown
}) {
  const t = useWords()
  const { button, to } = props
  const client = useWicaClient()
  const state = usePresses().get(button.id)
  const box = useRef<unknown>(null)
  const was = useRef(state)
  useEffect(() => {
    // A second press of a double click takes nothing back.
    if (was.current !== state && box.current instanceof Element) replaced(box.current)
    was.current = state
  }, [state])
  const says =
    to === undefined ? button.name : t('rooms:buttonTo', { button: button.name, name: to.name })
  return (
    <WebView ref={box as never} role="listitem" style={classes('wica-own-place')}>
      <WebPressable
        role="button"
        aria-label={
          state === 'undo'
            ? t('rooms:buttonUndo', { button: says })
            : state === 'sent'
              ? t('rooms:buttonSent', { button: says })
              : says
        }
        onPress={() => {
          if (state === undefined)
            press(
              button.id,
              () => props.onSend(button),
              () =>
                client.send(button.conversation, {
                  id: crypto.randomUUID(),
                  parts: [{ type: 'text', text: button.text }],
                }),
            )
          else if (state === 'undo') takeBack(button.id)
        }}
        style={classes(`wica-own wic-focus${state === undefined ? '' : ` wica-own-${state}`}`)}
      >
        {to?.crab ? (
          <Avatar id={button.conversation} />
        ) : (
          <Icon name={state === 'sent' ? 'check' : 'paper-plane-right'} size={16} />
        )}
        {/* Both stay in the page, so that the button keeps its width and nothing moves. */}
        <WebView style={classes('wica-own-words')}>
          <WebText style={classes('wica-own-name')} aria-hidden={state !== undefined}>
            {button.name}
          </WebText>
          <WebText style={classes('wica-own-now')} aria-hidden>
            {state === 'undo' ? t('common:undo') : state === 'sent' ? t('rooms:sent') : ''}
          </WebText>
        </WebView>
      </WebPressable>
    </WebView>
  )
}

/** The buttons of `buttons`, the first ones in sight, with the way to change them. */
function Row(props: {
  readonly buttons: readonly ButtonView[]
  readonly nameOf?: (button: ButtonView) => { readonly name: string; readonly crab: boolean }
  readonly onSend: (button: ButtonView) => unknown
  readonly look: string
}) {
  const t = useWords()
  const [whole, setWhole] = useState(false)
  const [changing, setChanging] = useState(false)
  const presses = usePresses()
  const { buttons } = props
  const waiting = buttons.filter(({ id }) => presses.get(id) === 'undo')
  if (buttons.length === 0 && !changing) return null
  return (
    <WebView style={classes(`wica-owns ${props.look}`)}>
      <WebView role="list" aria-label={t('rooms:yourButtons')} style={classes('wica-owns-list')}>
        {(whole ? buttons : buttons.slice(0, SHOWN)).map((button) => (
          <OwnButton
            key={button.id}
            button={button}
            onSend={props.onSend}
            {...(props.nameOf ? { to: props.nameOf(button) } : {})}
          />
        ))}
      </WebView>
      {buttons.length > SHOWN ? (
        <Button
          variant="quiet"
          onClick={() => setWhole(!whole)}
          label={
            whole ? t('rooms:showFewer') : t('rooms:showMore', { count: buttons.length - SHOWN })
          }
        />
      ) : null}
      <IconButton
        icon="pencil-simple"
        label={t('rooms:changeButtons')}
        onPress={() => setChanging(true)}
      />
      <WebText role="status" style={classes('wica-hidden')}>
        {waiting.map(({ name }) => t('rooms:sentSoon', { name }))}
      </WebText>
      <Apart>
        <Dialog title={t('rooms:yourButtons')} open={changing} onClose={() => setChanging(false)}>
          {changing ? (
            <Change buttons={buttons} {...(props.nameOf ? { nameOf: props.nameOf } : {})} />
          ) : null}
        </Dialog>
      </Apart>
    </WebView>
  )
}

/** Draws outside the form of the message field, which Enter in another field would send. */
const Apart = ({ children }: { readonly children: ReactNode }) =>
  createPortal(children, document.getElementById('root')!)

/** Each button with its name and its request, which the person corrects in place. */
function Change(props: {
  readonly buttons: readonly ButtonView[]
  readonly nameOf?: (button: ButtonView) => { readonly name: string }
}) {
  const t = useWords()
  return props.buttons.length === 0 ? (
    <Empty>{t('rooms:noButton')}</Empty>
  ) : (
    <WebView role="list" style={classes('wica-owns-change')}>
      {props.buttons.map((button) => (
        <ChangeOne key={button.id} button={button} to={props.nameOf?.(button).name} />
      ))}
    </WebView>
  )
}

function ChangeOne(props: { readonly button: ButtonView; readonly to: string | undefined }) {
  const t = useWords()
  const { button } = props
  const client = useWicaClient()
  const [name, setName] = useState(button.name)
  const [text, setText] = useState(button.text)
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const changed = name.trim() !== button.name || text.trim() !== button.text
  const run = async (what: 'save' | 'remove') => {
    setBusy(what)
    setFailed(null)
    const done =
      what === 'save'
        ? await client.changeButton(button.id, { name: name.trim(), text: text.trim() })
        : await client.removeButton(button.id)
    setBusy(null)
    if (!done.ok) return setFailed(describe(done.failure))
    await readButtons(client)
  }
  return (
    <WebView role="listitem" style={classes('wica-owns-one')}>
      <TextInput
        label={
          props.to === undefined
            ? t('rooms:buttonName')
            : t('rooms:buttonNameTo', { name: props.to })
        }
        value={name}
        maxLength={40}
        onChange={(event) => setName(event.target.value)}
      />
      <TextArea
        label={t('rooms:whatItSends')}
        value={text}
        rows={2}
        maxLength={4000}
        onChange={(event) => setText(event.target.value)}
      />
      <WebView style={classes('wica-owns-acts')}>
        <Button
          variant="ink"
          onClick={() => void run('save')}
          busy={busy === 'save'}
          disabled={!changed || name.trim() === '' || text.trim() === '' || busy !== null}
          label={t('rooms:save')}
        />
        <Button
          variant="quiet"
          onClick={() => void run('remove')}
          busy={busy === 'remove'}
          disabled={busy !== null}
          label={t('rooms:removeButton')}
        />
      </WebView>
      {failed === null ? null : (
        <WebText role="alert" style={classes('wica-owns-failed')}>
          {failed}
        </WebText>
      )}
    </WebView>
  )
}

/** The buttons of one room, at the bottom of its message field. */
export function RoomButtons(props: {
  readonly room: string
  readonly onSend: (text: string) => unknown
}) {
  const buttons = useButtons().filter(({ conversation }) => conversation === props.room)
  return <Row buttons={buttons} onSend={({ text }) => props.onSend(text)} look="wica-owns-room" />
}

/** The buttons of every room of the person, in the hall. */
export function HallButtons() {
  const { agents, channels } = useRooms()
  const send = useSendRequest()
  const buttons = useButtons().flatMap((button) => {
    const agent = agents.find(({ id }) => id === button.conversation)
    const channel = channels.find(({ id }) => id === button.conversation)
    const name = agent?.name ?? channel?.title
    return name === undefined ? [] : [{ button, to: { name, crab: agent !== undefined } }]
  })
  return (
    <Row
      buttons={buttons.map(({ button }) => button)}
      nameOf={({ id }) => buttons.find(({ button }) => button.id === id)!.to}
      onSend={send}
      look="wica-owns-hall"
    />
  )
}

/** Makes a button of a message the person sent, in one press. */
export function MakeButton(props: { readonly room: string; readonly text: string }) {
  const t = useWords()
  const client = useWicaClient()
  const notice = useNotice()
  const [busy, setBusy] = useState(false)
  const has = useButtons().some(
    ({ conversation, text }) => conversation === props.room && text === props.text.trim(),
  )
  if (has) return null
  const make = async () => {
    setBusy(true)
    const made = await client.makeButton(props.room, { text: props.text })
    setBusy(false)
    if (!made.ok) return notice({ text: describe(made.failure), warn: true })
    const { id, name } = made.value
    await readButtons(client)
    notice({
      text: t('rooms:buttonMade', { name }),
      action: {
        label: t('common:undo'),
        run: async () => {
          await client.removeButton(id)
          await readButtons(client)
        },
      },
    })
  }
  return (
    <IconButton icon="plus" label={t('rooms:makeButton')} busy={busy} onPress={() => void make()} />
  )
}
