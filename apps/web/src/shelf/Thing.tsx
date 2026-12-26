// One thing of the shelf, open beside the conversation (ADR 0073): a text the person changes in
// place, a page that still works, in the closed frame of ADR 0059, or a file.

import { Button, Skeleton } from '@workers-intelligence-commons/components'
import type { ClientFailure } from '@workers-intelligence-commons/wica-client'
import type { ThingContentView, ThingView } from '@workers-intelligence-commons/wica-client/api'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { classes, WebText, WebView } from '../ui/web.ts'
import { KeptImage } from '../conversation/Parts.tsx'
import { describe } from '../failures.ts'
import { OutLink } from '../Link.tsx'
import { PageFrame } from '../pages/PageFrame.tsx'
import type { ShownPage } from '../pages/pages.ts'
import { IconButton } from '../ui/IconButton.tsx'
import { Help, Unread } from '../ui/kit.tsx'
import { Menu, MenuRow, MenuRule } from '../ui/Menu.tsx'
import { NameField, UNNAMED, useChange, useTakeOff } from './actions.tsx'
import { resume } from './drafts.ts'
import { nameFrom, type ShelfPlace } from './place.ts'
import { TextSheet } from './TextSheet.tsx'
import { useWriterName } from './who.ts'

type Content =
  | { readonly state: 'loading' }
  | { readonly state: 'failed'; readonly failure: ClientFailure }
  | { readonly state: 'ready'; readonly value: ThingContentView }

/** What a thing holds. A page is read again when it changes; what was shown stays meanwhile. */
function useContent(thing: ThingView) {
  const client = useWicaClient()
  const [content, setContent] = useState<Content>({ state: 'loading' })
  const read = useCallback(async () => {
    // What a closed page left of a text comes first, so that the text opens with it.
    if (thing.kind === 'text') await resume(client, thing.id)
    const answer = await client.thing(thing.id)
    setContent((shown) =>
      answer.ok
        ? { state: 'ready', value: answer.value }
        : shown.state === 'ready'
          ? shown
          : { state: 'failed', failure: answer.failure },
    )
  }, [client, thing.id, thing.kind])
  const changed = thing.kind === 'page' ? thing.updatedAt : ''
  useEffect(() => {
    void read()
  }, [read, changed])
  return { content, read }
}

const sizeOf = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : `${(bytes / 1e6).toFixed(1)} MB`

export function Thing(props: {
  readonly thing: ThingView
  readonly place: ShelfPlace
  /** Whether it was erased while it was open: a text stays, for what the person was writing. */
  readonly gone?: boolean
}) {
  const { thing, place, gone = false } = props
  const client = useWicaClient()
  const change = useChange()
  const takeOff = useTakeOff()
  const { content, read } = useContent(thing)
  const [naming, setNaming] = useState(false)
  const [moving, setMoving] = useState(false)
  const [history, setHistory] = useState(false)
  const panel = useRef<HTMLDivElement | null>(null)
  const words = useRef<string | null>(null)
  const { show } = place
  const off = thing.takenAt !== null
  const changes = place.changes && !off && !gone
  const folders = place.things.filter(({ kind }) => kind === 'folder')
  const fresh = thing.name === UNNAMED

  // The person who opened it goes on from it; back on the shelf, from the object they pressed.
  const back = () => {
    show(null)
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-thing="${CSS.escape(thing.id)}"]`)?.focus(),
    )
  }
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('.wica-open-head button')?.focus()
  }, [])
  // A text nobody named takes its first line as its name once the person leaves it.
  const unnamed = useRef(fresh)
  unnamed.current = fresh && changes
  useEffect(
    () => () => {
      const name = words.current === null ? null : nameFrom(words.current)
      if (unnamed.current && name !== null) void client.renameThing(thing.id, name)
    },
    [client, thing.id],
  )

  const notice =
    gone || off ? (
      <WebView style={classes('wica-text-others')} role="status">
        <WebText role="paragraph" style={classes('wica-text-others-words')}>
          {gone
            ? 'This text was erased. Its words are still here until you leave.'
            : 'This is off the shelf, and is erased in 30 days.'}
        </WebText>
        {!place.changes ? null : gone ? (
          <Button
            variant="quiet"
            label="Keep as new text"
            onClick={() =>
              void change(
                client.newText(place.room, { name: thing.name, text: words.current ?? '' }),
              ).then((made) => {
                if (made !== null) show(made.id)
              })
            }
          />
        ) : (
          <Button
            variant="quiet"
            label="Put it back"
            onClick={() => void change(client.putBackOnShelf(thing.id))}
          />
        )}
      </WebView>
    ) : null

  return (
    <WebView
      ref={panel}
      style={classes('wica-open-thing')}
      dataSet={{ openThing: thing.id }}
      onKeyDown={(pressed) => {
        const event = pressed as unknown as KeyboardEvent
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.stopPropagation()
        back()
      }}
    >
      <WebView style={classes('wica-open-head')}>
        <IconButton icon="arrow-left" label="Back to the shelf" tip="down" onPress={back} />
        {naming ? (
          <NameField
            label="Its name"
            value={thing.name}
            onDone={(name) => {
              setNaming(false)
              if (name !== null) void change(client.renameThing(thing.id, name))
            }}
          />
        ) : (
          <WebText role="heading" aria-level={3} style={classes('wica-open-name')}>
            {thing.name}
          </WebText>
        )}
        {gone ? null : (
          <Menu label={`Actions for ${thing.name}`} tip="down">
            {(close) => {
              if (moving)
                return (
                  <>
                    {folders.map((folder) => (
                      <MenuRow
                        key={folder.id}
                        label={folder.name}
                        current={folder.id === thing.folder}
                        onPress={() => {
                          void change(client.moveThings(place.room, [thing.id], folder.id))
                          setMoving(false)
                          close()
                        }}
                      />
                    ))}
                    <MenuRow
                      label="On the shelf, in no folder"
                      current={thing.folder === null}
                      onPress={() => {
                        void change(client.moveThings(place.room, [thing.id], null))
                        setMoving(false)
                        close()
                      }}
                    />
                  </>
                )
              return (
                <>
                  {thing.kind === 'text' ? (
                    <>
                      <MenuRow
                        icon="copy"
                        label="Copy the text"
                        onPress={() => {
                          void navigator.clipboard.writeText(words.current ?? '')
                          close()
                        }}
                      />
                      <MenuRow
                        icon="clock-counter-clockwise"
                        label="Earlier versions"
                        onPress={() => {
                          setHistory(true)
                          close()
                        }}
                      />
                    </>
                  ) : null}
                  {changes ? (
                    <>
                      <MenuRow
                        icon="pencil-simple"
                        label="Rename it"
                        onPress={() => {
                          setNaming(true)
                          close()
                        }}
                      />
                      {folders.length > 0 ? (
                        <MenuRow
                          icon="arrow-bend-down-right"
                          label="Put it in a folder"
                          onPress={() => setMoving(true)}
                        />
                      ) : null}
                      <MenuRule />
                      <MenuRow
                        icon="trash"
                        danger
                        label="Take it off the shelf"
                        onPress={() => {
                          close()
                          void takeOff(thing)
                          show(null)
                        }}
                      />
                    </>
                  ) : null}
                </>
              )
            }}
          </Menu>
        )}
      </WebView>
      <WebView style={classes('wica-open-body')}>
        {content.state === 'loading' ? <Skeleton lines={4} label="Opening it" /> : null}
        {content.state === 'failed' ? (
          <Unread onRetry={read}>{describe(content.failure)}</Unread>
        ) : null}
        {content.state !== 'ready' ? null : content.value.text !== undefined ? (
          <TextSheet
            thing={thing}
            start={content.value}
            changes={changes}
            gone={gone}
            notice={notice}
            fresh={fresh}
            history={history}
            onHistory={setHistory}
            onWords={(text) => void (words.current = text)}
          />
        ) : content.value.page !== undefined ? (
          <KeptPage thing={thing} content={content.value} />
        ) : (
          <KeptFile thing={thing} />
        )}
      </WebView>
      {thing.kind === 'text' ? null : notice}
    </WebView>
  )
}

/** A page of a Wicamarade, which works as it did in the conversation and speaks to its room. */
function KeptPage(props: { readonly thing: ThingView; readonly content: ThingContentView }) {
  const { thing, content } = props
  const client = useWicaClient()
  const nameOf = useWriterName()
  const page = useMemo<ShownPage>(
    () => ({
      kind: 'agent',
      callId: thing.source?.replace(/^call:/u, '') ?? thing.id,
      html: content.page?.html ?? '',
      data: content.page?.data ?? null,
    }),
    [thing.source, thing.id, content.page],
  )
  return (
    <PageFrame
      conversationId={thing.room}
      page={page}
      maker={nameOf(thing.by)}
      kept={(message) => client.sendFromKeptPage(thing.id, message)}
    />
  )
}

function KeptFile(props: { readonly thing: ThingView }) {
  const { thing } = props
  const client = useWicaClient()
  const { file } = thing
  if (file === null) return <Help>This file is not there any more.</Help>
  return (
    <WebView style={classes('wica-kept-file')}>
      <WebText role="paragraph" style={classes('wica-kept-line')}>
        <OutLink href={client.fileAddress(file.id)}>Download it</OutLink> ({sizeOf(file.size)})
      </WebText>
      {file.mediaType.startsWith('image/') ? (
        <KeptImage file={file.id} mediaType={file.mediaType} label={thing.name} />
      ) : null}
    </WebView>
  )
}
