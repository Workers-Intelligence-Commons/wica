// What a room holds, along its wall (ADR 0108): an image of the person's own, then the objects in
// their places. They stand in the room the name and the papers of the wall leave, take no press, and
// one that has no room is left out whole. Nothing here ever moves.

import type { RoomDecor, RoomPicture } from '@workers-intelligence-commons/wica-client/api'
import { ROOM_PLACES } from '@workers-intelligence-commons/wica-client/api'
import { RoomObject } from '@workers-intelligence-commons/wica-crab'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect, useRef, useState } from 'react'
import { useWords } from '../language/i18n.ts'
import { classes, WebView } from '../ui/web.ts'

/** The places of a room in order, with what each holds. */
export const placesOf = (decor: RoomDecor) =>
  Array.from({ length: ROOM_PLACES }, (_, i) => ({
    place: i + 1,
    object: decor.objects.find(({ place }) => place === i + 1)?.object ?? null,
  }))

export function Decor({ decor }: { readonly decor: RoomDecor }) {
  const t = useWords()
  if (decor.picture === null && decor.objects.length === 0) return null
  return (
    <WebView style={classes('wica-decor')}>
      {/* Nothing before the first object, so that one too wide for the line leaves it as well. */}
      <WebView style={classes('wica-decor-start')} />
      {decor.picture === null ? null : <Hung picture={decor.picture} />}
      {placesOf(decor).map(({ place, object }) => (
        <WebView
          key={place}
          style={classes(
            object === null ? 'wica-decor-place wica-decor-empty' : 'wica-decor-place',
          )}
        >
          {object === null ? null : <RoomObject name={object} label={t(`look:${object}`)} />}
        </WebView>
      ))}
    </WebView>
  )
}

/** The height an image is drawn at, for the sharpest screens. */
const DRAWN_HEIGHT = 240

/**
 * An image of the person's own in its frame. It is painted once, so one made of several images stays
 * on its first, and nothing in it runs. One that cannot be read leaves no frame.
 */
export function Hung({ picture }: { readonly picture: RoomPicture }) {
  const client = useWicaClient()
  const frame = useRef<HTMLElement>(null)
  const [unread, setUnread] = useState(false)
  const { file } = picture
  useEffect(() => {
    let gone = false
    setUnread(false)
    const canvas = document.createElement('canvas')
    frame.current?.replaceChildren(canvas)
    void (async () => {
      const read = await client.file(file)
      const image = read.ok
        ? await createImageBitmap(read.value, {
            resizeHeight: DRAWN_HEIGHT,
            resizeQuality: 'high',
          }).catch(() => null)
        : null
      if (!gone && image === null) setUnread(true)
      if (!gone && image !== null) {
        canvas.width = image.width
        canvas.height = image.height
        canvas.getContext('2d')?.drawImage(image, 0, 0)
      }
      image?.close()
    })()
    return () => {
      gone = true
    }
  }, [client, file])
  return (
    <WebView
      ref={frame}
      role="img"
      aria-label={picture.words}
      style={classes(unread ? 'wica-hung wica-hung-unread' : 'wica-hung')}
    />
  )
}
