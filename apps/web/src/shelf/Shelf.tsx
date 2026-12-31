// The shelf of a room (ADR 0073; the wica-interface skill, "The shelf"): everything kept there, as
// objects of cut paper. A press on one opens it beside the conversation; a folder opens where it
// lies and shows its papers. Several things go in a folder together, by dragging them onto it or by
// picking them.

import { explains } from '../explain/explanations.ts'
import { Button, Select, Skeleton, TextInput } from '@workers-intelligence-commons/components'
import type { ThingView } from '@workers-intelligence-commons/wica-client/api'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Paper } from '@workers-intelligence-commons/wica-crab'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useWords } from '../language/i18n.ts'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { Icon } from '@workers-intelligence-commons/icons'
import { IconButton } from '../ui/IconButton.tsx'
import { Empty } from '../ui/kit.tsx'
import { NameField, unnamed, useChange, useTakeOff } from './actions.tsx'
import { useDragToFolder } from './drag.ts'
import { resume } from './drafts.ts'
import { isFound, MANY, type ShelfPlace, useShelfPlace } from './place.ts'
import { Thing } from './Thing.tsx'

export function Shelf() {
  const place = useShelfPlace()
  /** What is open, as it was last on the shelf. */
  const last = useRef<ThingView | null>(null)
  if (place === null) return null
  const thing = [...place.things, ...place.taken].find(({ id }) => id === place.open)
  if (thing !== undefined) last.current = thing
  // A text erased by someone else stays open: the person may be writing in it.
  const erased = last.current
  if (thing === undefined && place.open !== null && erased?.id === place.open)
    if (erased.kind === 'text') return <Thing key={erased.id} thing={erased} place={place} gone />
  return thing === undefined || thing.kind === 'folder' ? (
    <Things place={place} />
  ) : (
    <Thing key={thing.id} thing={thing} place={place} />
  )
}

function Things(props: { readonly place: ShelfPlace }) {
  const t = useWords()
  const { room, things, taken, changes, show, isLoading } = props.place
  const client = useWicaClient()
  const change = useChange()
  const [sought, setSought] = useState('')
  /** The things picked to go in a folder together; `null` while nobody picks. */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  const { unfolded: opened, unfold: setOpened } = props.place
  const [making, setMaking] = useState(false)
  const all = things.map(({ id }) => id).join(' ')
  // What was typed here and never reached Wica goes now.
  useEffect(() => {
    for (const id of all.split(' ')) if (id !== '') void resume(client, id)
  }, [client, all])

  // Things keep the order they had when the shelf was opened, folders first and the latest before the
  // others: one that comes meanwhile goes last, so that none moves while the person aims at it.
  const order = useRef<Map<string, number>>(new Map())
  const offers = useRef(false)
  if (!isLoading) {
    if (order.current.size === 0) offers.current = things.length >= MANY
    const latest = order.current.size === 0 ? things.toReversed() : things
    for (const { id } of [
      ...latest.filter(({ kind }) => kind === 'folder'),
      ...latest.filter(({ kind }) => kind !== 'folder'),
    ])
      if (!order.current.has(id)) order.current.set(id, order.current.size)
  }
  const placed = things.toSorted(
    (a, b) => (order.current.get(a.id) ?? 0) - (order.current.get(b.id) ?? 0),
  )
  const folders = placed.filter(({ kind }) => kind === 'folder')
  const isFolder = new Set(folders.map(({ id }) => id))
  const papersOf = (folder: string) => placed.filter((it) => it.folder === folder)
  /** What lies on the shelf itself: a thing whose folder was taken off lies there too. */
  const top = placed.filter(
    (it) => it.kind === 'folder' || it.folder === null || !isFolder.has(it.folder),
  )
  const looking = sought.trim() !== ''
  // The names and first words answer at once, then Wica looks in the whole texts.
  const [inside, setInside] = useState<{ readonly of: string; readonly ids: Set<string> } | null>(
    null,
  )
  useEffect(() => {
    const words = sought.trim()
    if (words === '') return
    let left = false
    const timer = setTimeout(async () => {
      const answer = await client.findOnShelf(room, words)
      if (!left && answer.ok)
        setInside({ of: words, ids: new Set(answer.value.things.map(({ id }) => id)) })
    }, 200)
    return () => {
      left = true
      clearTimeout(timer)
    }
  }, [client, room, sought, all])
  const looked = inside?.of === sought.trim() ? inside.ids : null
  const found = looking ? placed.filter((it) => isFound(it, sought) || looked?.has(it.id)) : null

  const write = async () => {
    setMaking(true)
    const made = await change(client.newText(room, { name: unnamed(), text: '' }))
    setMaking(false)
    if (made !== null) show(made.id)
  }
  const move = async (ids: readonly string[], folder: string | null) => {
    await change(client.moveThings(room, ids, folder))
    if (folder !== null) setOpened(new Set([...opened, folder]))
  }
  const gather = async (name: string, ids: readonly string[]) => {
    const made = await change(client.newFolder(room, { name, things: ids }))
    if (made !== null) setOpened(new Set([...opened, made.id]))
  }

  const shelf = useRef<unknown>(null)
  useDragToFolder(
    shelf,
    changes && things.length > 0,
    (thing, folder) => void move([thing], folder),
  )

  if (isLoading)
    return (
      <WebView style={classes('wica-shelf')}>
        <Skeleton lines={3} label={t('shelf:opening')} />
      </WebView>
    )
  if (things.length === 0 && taken.length === 0)
    return (
      <WebView {...explains('shelf')} style={classes('wica-shelf')}>
        <Empty>{t('shelf:empty')}</Empty>
        {changes ? (
          <WebView style={classes('wica-shelf-start')}>
            <Button
              variant="quiet"
              busy={making}
              label={t('shelf:write')}
              onClick={() => void write()}
            />
          </WebView>
        ) : null}
      </WebView>
    )

  const object = (thing: ThingView) => (
    <OnShelf
      key={thing.id}
      thing={thing}
      holds={thing.kind === 'folder' ? papersOf(thing.id).length : 0}
      open={opened.has(thing.id)}
      picked={picked === null || thing.kind === 'folder' ? null : picked.has(thing.id)}
      onPress={() => {
        if (picked !== null && thing.kind !== 'folder') {
          const next = new Set(picked)
          if (!next.delete(thing.id)) next.add(thing.id)
          return setPicked(next)
        }
        if (thing.kind !== 'folder') return show(thing.id)
        const next = new Set(opened)
        if (!next.delete(thing.id)) next.add(thing.id)
        setOpened(next)
      }}
    />
  )
  return (
    <WebView
      {...explains('shelf')}
      ref={shelf}
      style={classes(`wica-shelf${picked === null ? '' : ' wica-shelf-picking'}`)}
    >
      <WebView style={classes('wica-shelf-tools')}>
        {offers.current ? (
          <TextInput
            type="search"
            label={t('shelf:find')}
            placeholder={t('shelf:find')}
            className="wica-bare-field"
            value={sought}
            onChange={(event) => setSought(event.target.value)}
          />
        ) : null}
        {!changes ? null : (
          <>
            <Button
              variant="quiet"
              busy={making}
              label={t('shelf:write')}
              onClick={() => void write()}
            />
            {things.some(({ kind }) => kind !== 'folder') ? (
              // It stays while the person picks, so that nothing under it moves.
              <Button
                variant="quiet"
                label={t('shelf:putInFolder')}
                aria-pressed={picked !== null}
                onClick={() => setPicked(picked === null ? new Set() : null)}
              />
            ) : null}
          </>
        )}
      </WebView>
      {found !== null ? (
        found.length === 0 ? (
          looked === null ? null : (
            <Empty>{t('shelf:notFound')}</Empty>
          )
        ) : (
          <WebView role="list" style={classes('wica-things')} aria-label={t('shelf:found')}>
            {found.map(object)}
          </WebView>
        )
      ) : (
        <WebView role="list" style={classes('wica-things')} aria-label={t('shelf:onTheShelf')}>
          {top.flatMap((it) => [
            object(it),
            ...(opened.has(it.id)
              ? [
                  <OpenFolder
                    key={`${it.id}:in`}
                    folder={it}
                    empty={papersOf(it.id).length === 0}
                    changes={changes}
                  >
                    {papersOf(it.id).map(object)}
                  </OpenFolder>,
                ]
              : []),
          ])}
        </WebView>
      )}
      {taken.length > 0 && !looking ? <TakenOff place={props.place} /> : null}
      {picked === null || !changes ? null : (
        <Picking
          count={picked.size}
          folders={folders}
          onMove={async (folder) => {
            await move([...picked], folder)
            setPicked(null)
          }}
          onGather={async (name) => {
            await gather(name, [...picked])
            setPicked(null)
          }}
          onCancel={() => setPicked(null)}
        />
      )}
    </WebView>
  )
}

/** One thing, as the object it is, with its name under it. */
function OnShelf(props: {
  readonly thing: ThingView
  readonly holds: number
  readonly open: boolean
  /** Whether it is picked, while the person picks. */
  readonly picked: boolean | null
  readonly onPress: () => void
}) {
  const t = useWords()
  const { thing, holds, picked } = props
  const folder = thing.kind === 'folder'
  const what =
    thing.kind === 'folder' ? t('shelf:holds', { count: holds }) : t(`shelf:${thing.kind}`)
  return (
    <WebView role="listitem" style={classes('wica-thing-place')}>
      <WebPressable
        role="button"
        dataSet={{ thing: thing.id, kind: thing.kind }}
        style={classes(`wica-thing-object wic-focus${picked ? ' wica-thing-picked' : ''}`)}
        aria-label={`${thing.name}, ${what}`}
        {...(folder ? { 'aria-expanded': props.open } : {})}
        {...(picked === null ? {} : { 'aria-pressed': picked })}
        onPress={props.onPress}
      >
        <Paper
          kind={thing.kind}
          words={thing.excerpt}
          holds={holds}
          open={props.open}
          className="wica-thing-paper"
        />
        <WebText style={classes('wica-thing-name')}>{thing.name}</WebText>
      </WebPressable>
    </WebView>
  )
}

/** The inside of an open folder, with its papers and what can be done with it. */
function OpenFolder(props: {
  readonly folder: ThingView
  readonly empty: boolean
  readonly changes: boolean
  readonly children: ReactNode
}) {
  const t = useWords()
  const { folder } = props
  const client = useWicaClient()
  const change = useChange()
  const takeOff = useTakeOff()
  const [naming, setNaming] = useState(false)
  return (
    <WebView role="listitem" style={classes('wica-folder-open')}>
      <WebView style={classes('wica-folder-head')}>
        {naming ? (
          <NameField
            label={t('shelf:folderName')}
            value={folder.name}
            onDone={(name) => {
              setNaming(false)
              if (name !== null) void change(client.renameThing(folder.id, name))
            }}
          />
        ) : (
          <WebText style={classes('wica-folder-name')}>{folder.name}</WebText>
        )}
        {props.changes && !naming ? (
          <>
            <IconButton
              icon="pencil-simple"
              label={t('shelf:renameFolder')}
              onPress={() => setNaming(true)}
            />
            <IconButton
              icon="trash"
              label={t('shelf:takeFolderOff')}
              onPress={() => void takeOff(folder)}
            />
          </>
        ) : null}
      </WebView>
      {props.empty ? (
        <Empty>{t('shelf:folderEmpty')}</Empty>
      ) : (
        <WebView role="list" style={classes('wica-things')}>
          {props.children}
        </WebView>
      )}
    </WebView>
  )
}

/** Above so many folders, they are a list that opens, so that what acts on the things stays small. */
const FEW = 3

/** What the person does with the things they picked. */
function Picking(props: {
  readonly count: number
  readonly folders: readonly ThingView[]
  readonly onMove: (folder: string | null) => Promise<void>
  readonly onGather: (name: string) => Promise<void>
  readonly onCancel: () => void
}) {
  const t = useWords()
  const { count, folders } = props
  const [naming, setNaming] = useState(false)
  const [chosen, setChosen] = useState('')
  return (
    <WebView style={classes('wica-picking')} role="group" aria-label={t('shelf:putInFolder')}>
      <WebText style={classes('wica-picking-words')} role="status">
        {count === 0 ? t('shelf:pick') : t('shelf:picked', { count })}
      </WebText>
      {count === 0 ? null : naming ? (
        <NameField
          label={t('shelf:newFolderName')}
          value=""
          placeholder={t('shelf:nameThenEnter')}
          onDone={(name) => {
            if (name === null) setNaming(false)
            else void props.onGather(name)
          }}
        />
      ) : (
        <WebView style={classes('wica-picking-where')}>
          <Button variant="ink" label={t('shelf:newFolder')} onClick={() => setNaming(true)} />
          {folders.length > FEW ? (
            <>
              <Select
                label={t('shelf:aFolder')}
                className="wica-bare-field"
                value={chosen}
                onChange={(event) => setChosen(event.target.value)}
                options={[
                  { value: '', label: t('shelf:chooseFolder') },
                  ...folders.map(({ id, name }) => ({ value: id, label: name })),
                ]}
              />
              <Button
                variant="quiet"
                label={t('shelf:putThere')}
                disabled={chosen === ''}
                onClick={() => void props.onMove(chosen)}
              />
            </>
          ) : (
            folders.map((folder) => (
              <Button
                key={folder.id}
                variant="quiet"
                label={folder.name}
                onClick={() => void props.onMove(folder.id)}
              />
            ))
          )}
          {folders.length > 0 ? (
            <Button
              variant="quiet"
              label={t('shelf:outOfFolders')}
              onClick={() => void props.onMove(null)}
            />
          ) : null}
        </WebView>
      )}
      <Button variant="quiet" label={t('common:cancel')} onClick={props.onCancel} />
    </WebView>
  )
}

/** What was taken off, which goes back in one press or is erased for good. */
function TakenOff(props: { readonly place: ShelfPlace }) {
  const t = useWords()
  const { taken, things, changes } = props.place
  const client = useWicaClient()
  const change = useChange()
  const [shown, setShown] = useState(things.length === 0)
  const [erasing, setErasing] = useState<string | null>(null)
  const left = new Map(taken.map(({ id, takenAt }) => [id, takenAt]))
  // What left with its folder comes back with it, so the folder alone is listed.
  const listed = taken.filter((it) => it.folder === null || left.get(it.folder) !== it.takenAt)
  return (
    <WebView style={classes('wica-taken')}>
      <WebPressable
        role="button"
        aria-expanded={shown}
        style={classes('wica-taken-title wic-focus')}
        onPress={() => setShown(!shown)}
      >
        <Icon name={shown ? 'caret-down' : 'caret-right'} size={16} />
        <WebText style={classes('wica-taken-words')}>
          {t('shelf:takenOff', { number: listed.length })}
        </WebText>
      </WebPressable>
      {!shown ? null : (
        <WebView role="list">
          {listed.map((thing) => (
            <WebView role="listitem" key={thing.id} style={classes('wica-taken-row')}>
              <WebText style={classes('wica-taken-name')}>{thing.name}</WebText>
              {!changes ? null : erasing === thing.id ? (
                <WebView style={classes('wica-taken-actions')}>
                  <Button
                    variant="quiet"
                    label={t('shelf:eraseForGood')}
                    onClick={() => {
                      setErasing(null)
                      void change(client.eraseThing(thing.id))
                    }}
                  />
                  <Button
                    variant="quiet"
                    label={t('shelf:keepIt')}
                    onClick={() => setErasing(null)}
                  />
                </WebView>
              ) : (
                <WebView style={classes('wica-taken-actions')}>
                  <Button
                    variant="quiet"
                    label={t('shelf:putBack')}
                    onClick={() => void change(client.putBackOnShelf(thing.id))}
                  />
                  <IconButton
                    icon="trash"
                    label={t('shelf:eraseItForGood')}
                    tip="left"
                    onPress={() => setErasing(thing.id)}
                  />
                </WebView>
              )}
            </WebView>
          ))}
        </WebView>
      )}
    </WebView>
  )
}
