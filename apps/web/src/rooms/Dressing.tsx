// The window where the person dresses a Wicamarade's crab and decorates its room (ADR 0108). Each
// choice is one press and shows at once. To put an object somewhere, press the place, then the
// object. What the last change was, who made it, and the two ways back stay at the top. On a phone the
// crab, the room and "Undo the last change" stay in sight over the choices, and an object the wall of
// so narrow a screen leaves out says so.

import { Button, Dialog, TextInput } from '@workers-intelligence-commons/components'
import {
  CRAB_COLOURS,
  CRAB_DECORATIONS,
  CRAB_HATS,
  CRAB_INKS,
  type LookView,
  ROOM_OBJECTS,
  type RoomPicture,
  WALLS,
} from '@workers-intelligence-commons/wica-client/api'
import type { ClientResult } from '@workers-intelligence-commons/wica-client'
import {
  Crab,
  PALETTE_NAMES,
  PALETTES,
  partsWorn,
  RoomObject,
} from '@workers-intelligence-commons/wica-crab'
import { Icon } from '@workers-intelligence-commons/icons'
import { useAround, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { type ReactNode, useEffect, useState } from 'react'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { usePeople } from '../people/people.ts'
import { whenOf } from '../shelf/place.ts'
import { Failure } from '../ui/kit.tsx'
import { useLayout } from '../ui/useLayout.ts'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { Hung, placesOf } from './Decor.tsx'
import { useLeftOut } from './left-out.ts'

type Dressed = {
  readonly id: string
  readonly name: string
  readonly look: LookView
}

export function Dressing(
  props: Dressed & { readonly open: boolean; readonly onClose: () => void },
) {
  const t = useWords()
  return (
    <Dialog open={props.open} onClose={props.onClose} title={t('look:title', { name: props.name })}>
      {props.open ? <Choices {...props} /> : null}
    </Dialog>
  )
}

/** One thing to choose among a few: its drawing over its name. */
function Tile(props: {
  readonly name: string
  readonly chosen: boolean
  readonly onChoose: () => void
  readonly children?: ReactNode
}) {
  return (
    <WebPressable
      role="button"
      aria-pressed={props.chosen}
      onPress={props.onChoose}
      style={classes(`wica-tile wic-focus${props.chosen ? ' wica-tile-on' : ''}`)}
    >
      {props.children}
      <WebText style={classes('wica-tile-name')}>{props.name}</WebText>
    </WebPressable>
  )
}

function Tiles(props: {
  readonly label: string
  /** What the person should know of what is chosen here; absent where nothing is ever said. */
  readonly note?: string | null
  /** Why the last thing chosen here did not change. */
  readonly failure: string | null
  readonly children: ReactNode
}) {
  return (
    <WebView role="group" aria-label={props.label} style={classes('wica-tiles-of')}>
      <WebText style={classes('wica-tiles-label')} aria-hidden>
        {props.label}
      </WebText>
      {props.note === undefined ? null : (
        // Its line is kept while it is empty, so that nothing moves under the finger.
        <WebText role="status" style={classes('wica-tiles-note')}>
          {props.note}
        </WebText>
      )}
      <WebView style={classes('wica-tiles')}>{props.children}</WebView>
      <Failure>{props.failure}</Failure>
    </WebView>
  )
}

function Choices({ id, name, look }: Dressed) {
  const t = useWords()
  const client = useWicaClient()
  const { reload } = useAround()
  const { me } = usePeople()
  const [place, setPlace] = useState(1)
  const [busy, setBusy] = useState<string | null>(null)
  /** What did not change and why, said right there: the window is taller than the screen. */
  const [failed, setFailed] = useState<{ readonly what: string; readonly why: string } | null>(null)
  const failureOf = (...of: readonly string[]) =>
    failed !== null && of.includes(failed.what) ? failed.why : null
  const { wears, room, changed } = look
  const parts = partsWorn(id, wears)
  const places = placesOf(room)
  const phone = useLayout() === 'phone'
  const leftOut = useLeftOut(room)
  const run = async (what: string, change: () => ClientResult<unknown>) => {
    setBusy(what)
    setFailed(null)
    const done = await change()
    setBusy(null)
    // The room of someone else comes with what they share, which no stream tells.
    void reload()
    if (!done.ok) setFailed({ what, why: describe(done.failure) })
  }
  const dress = (what: keyof typeof wears, change: typeof wears) =>
    void run(what, () => client.dressCrab(id, change))
  const said = () => {
    if (changed === null) return t('look:untouched')
    const { by, at } = changed
    const when = whenOf(at)
    if (by.kind === 'agent' && by.id === id) return t('look:byIt', { name, when })
    if (by.kind === 'person' && by.id === me?.id) return t('look:byYou', { when })
    return t('look:bySomeone', { name: by.name ?? t('people:someone'), when })
  }
  const stage = (
    <WebView
      role="group"
      aria-label={t('look:stage')}
      style={classes(
        `wica-stage wica-wall-${PALETTES[parts.palette]!.shell}${room.wall === 'paper' ? '' : ` wica-painted wica-painted-${room.wall}`}`,
      )}
    >
      <WebView style={classes('wica-stage-crab')}>
        <Crab seed={id} wears={wears} size={88} scrap={room.wall !== 'paper'} />
        {room.picture === null ? null : <Hung picture={room.picture} />}
      </WebView>
      <WebView role="group" aria-label={t('look:places')} style={classes('wica-stage-places')}>
        {places.map(({ place: at, object }) => (
          <WebPressable
            key={at}
            role="button"
            aria-pressed={at === place}
            aria-label={
              object === null
                ? t('look:placeEmpty', { place: at })
                : `${t('look:placeHolds', { place: at, object: t(`look:${object}`) })}${
                    leftOut.has(at) ? `. ${t('look:widerOnly')}` : ''
                  }`
            }
            onPress={() => setPlace(at)}
            style={classes(
              `wica-stage-place wic-focus${at === place ? ' wica-stage-place-on' : ''}`,
            )}
          >
            {object === null ? null : <RoomObject name={object} />}
            <WebText style={classes('wica-stage-number')} aria-hidden>
              {at}
              {leftOut.has(at) ? <Icon name="eye-slash" size={16} /> : null}
            </WebText>
          </WebPressable>
        ))}
      </WebView>
    </WebView>
  )
  const undo = (
    <Button
      busy={busy === 'undo'}
      disabled={!look.undoes}
      onClick={() => void run('undo', () => client.undoLook(id, changed?.at))}
      label={t('look:undo')}
    />
  )
  return (
    <WebView style={classes('wica-dressing')}>
      {phone ? (
        <WebView style={classes('wica-dressing-top')}>
          {stage}
          {undo}
        </WebView>
      ) : (
        stage
      )}
      <WebView style={classes('wica-dressing-back')}>
        <WebText role="status" style={classes('wica-dressing-said')}>
          {said()}
        </WebText>
        <WebView style={classes('wica-dressing-acts')}>
          {phone ? null : undo}
          <Button
            variant="quiet"
            busy={busy === 'reset'}
            disabled={changed === null}
            onClick={() => void run('reset', () => client.resetLook(id))}
            label={t('look:reset')}
          />
        </WebView>
        <Failure>{failureOf('undo', 'reset')}</Failure>
      </WebView>

      <WebText role="heading" aria-level={3} style={classes('wica-dressing-title')}>
        {t('look:room')}
      </WebText>
      <Tiles
        label={t('look:objectAt', { place })}
        note={leftOut.has(place) ? t('look:widerOnly') : null}
        failure={failureOf('object')}
      >
        {[...ROOM_OBJECTS, null].map((object) => (
          <Tile
            key={object}
            name={t(object === null ? 'look:none' : `look:${object}`)}
            chosen={places[place - 1]!.object === object}
            onChoose={() =>
              void run('object', () => client.decorateRoom(id, { objects: [{ place, object }] }))
            }
          >
            {object === null ? null : <RoomObject name={object} className="wica-tile-object" />}
          </Tile>
        ))}
      </Tiles>
      <Tiles label={t('look:wall')} failure={failureOf('wall')}>
        {WALLS.map((wall) => (
          <Tile
            key={wall}
            name={t(`look:${wall}`)}
            chosen={room.wall === wall}
            onChoose={() => void run('wall', () => client.decorateRoom(id, { wall }))}
          >
            <WebView style={classes(`wica-tile-ink wica-tile-ink-${wall}`)} />
          </Tile>
        ))}
      </Tiles>
      <Picture
        id={id}
        picture={room.picture}
        busy={busy}
        failure={failureOf('hang', 'down', 'words')}
        run={run}
      />

      <WebText role="heading" aria-level={3} style={classes('wica-dressing-title')}>
        {t('look:crab')}
      </WebText>
      <Tiles label={t('look:colours')} failure={failureOf('colours')}>
        {CRAB_COLOURS.map((colours) => (
          <Tile
            key={colours}
            name={t(`look:${colours}`)}
            chosen={PALETTE_NAMES[parts.palette] === colours}
            onChoose={() => dress('colours', { colours })}
          >
            <Crab seed={id} wears={{ ...wears, colours }} size={56} />
          </Tile>
        ))}
      </Tiles>
      <Tiles label={t('look:hat')} failure={failureOf('hat')}>
        {CRAB_HATS.map((hat) => (
          <Tile
            key={hat}
            name={t(`look:${hat}`)}
            chosen={parts.hat === hat}
            onChoose={() => dress('hat', { hat })}
          >
            <Crab seed={id} wears={{ ...wears, hat }} size={56} />
          </Tile>
        ))}
      </Tiles>
      <Tiles label={t('look:hatInk')} failure={failureOf('hatInk')}>
        {/* The ink of the shell is not there: a hat would vanish on it. */}
        {CRAB_INKS.filter((ink) => ink !== PALETTES[parts.palette]!.shell).map((hatInk) => (
          <Tile
            key={hatInk}
            name={t(`look:${hatInk}`)}
            chosen={parts.hatInk === hatInk}
            onChoose={() => dress('hatInk', { hatInk })}
          >
            <Crab seed={id} wears={{ ...wears, hatInk }} size={56} />
          </Tile>
        ))}
      </Tiles>
      <Tiles label={t('look:decoration')} failure={failureOf('decoration')}>
        {CRAB_DECORATIONS.map((decoration) => (
          <Tile
            key={decoration}
            name={t(`look:${decoration}`)}
            chosen={parts.decoration === decoration}
            onChoose={() => dress('decoration', { decoration })}
          >
            <Crab seed={id} wears={{ ...wears, decoration }} size={56} />
          </Tile>
        ))}
      </Tiles>
    </WebView>
  )
}

/** The images a wall takes, which every browser draws. */
const IMAGES = 'image/png,image/jpeg,image/gif,image/webp,image/avif,image/bmp'

/** The image of the person's own: the file they choose, and what it shows in words. */
function Picture(props: {
  readonly id: string
  readonly picture: RoomPicture | null
  readonly busy: string | null
  readonly failure: string | null
  readonly run: (what: string, change: () => ClientResult<unknown>) => Promise<void>
}) {
  const t = useWords()
  const client = useWicaClient()
  const { id, picture, busy, run } = props
  const kept = picture?.words ?? ''
  const [words, setWords] = useState(kept)
  useEffect(() => setWords(kept), [kept])
  const hang = async (image: File) => {
    const added = await client.addFile(id, image.name, image)
    if (!added.ok) return added
    const hung = await client.hangPicture(id, { file: added.value.id })
    // An image that does not hang stays nowhere.
    if (!hung.ok) await client.removeFile(added.value.id)
    return hung
  }
  /** Whether the image is one this browser draws: a wall would hang the others as nothing. */
  const [undrawn, setUndrawn] = useState(false)
  const take = async (image: File) => {
    const drawn = await createImageBitmap(image).catch(() => null)
    drawn?.close()
    setUndrawn(drawn === null)
    if (drawn !== null) await run('hang', () => hang(image))
  }
  const choose = () => {
    setUndrawn(false)
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = IMAGES
    input.addEventListener('change', () => {
      const image = input.files?.[0]
      if (image) void take(image)
    })
    input.click()
  }
  return (
    <WebView role="group" aria-label={t('look:picture')} style={classes('wica-tiles-of')}>
      <WebText style={classes('wica-tiles-label')} aria-hidden>
        {t('look:picture')}
      </WebText>
      <WebText style={classes('wica-dressing-help')}>{t('look:pictureHelp')}</WebText>
      <WebView style={classes('wica-dressing-acts')}>
        <Button
          busy={busy === 'hang'}
          onClick={choose}
          label={t(picture === null ? 'look:hang' : 'look:hangAnother')}
        />
        {picture === null ? null : (
          <Button
            variant="quiet"
            busy={busy === 'down'}
            onClick={() => void run('down', () => client.takeDownPicture(id))}
            label={t('look:takeDown')}
          />
        )}
      </WebView>
      <Failure>{undrawn ? t('look:notDrawn') : props.failure}</Failure>
      {picture === null ? null : (
        <WebView style={classes('wica-dressing-words')}>
          <TextInput
            label={t('look:pictureWords')}
            value={words}
            maxLength={200}
            onChange={(event) => setWords(event.target.value)}
          />
          <Button
            busy={busy === 'words'}
            disabled={words.trim() === '' || words.trim() === kept}
            onClick={() =>
              void run('words', () =>
                client.hangPicture(id, { file: picture.file, words: words.trim() }),
              )
            }
            label={t('look:saveWords')}
          />
        </WebView>
      )}
    </WebView>
  )
}
