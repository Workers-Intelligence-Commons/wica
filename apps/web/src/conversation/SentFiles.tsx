// The photos and files the person sent with a message: each stays in it, opens or downloads, and
// goes on the shelf in one press.

import { useWords } from '../language/i18n.ts'
import type { FileView, Part } from '@workers-intelligence-commons/wica-client'
import { fileOfUri } from '@workers-intelligence-commons/wica-client/api'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Paper } from '@workers-intelligence-commons/wica-crab'
import { useEffect, useState } from 'react'
import { OutLink } from '../Link.tsx'
import { KeepOnShelf } from '../shelf/KeepPage.tsx'
import { useShelfPlace } from '../shelf/place.ts'
import { sizeWords } from '../ui/size-words.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { KeptImage, Parts } from './Parts.tsx'

type FilePart = Extract<Part, { type: 'file' }>

/** What each file is called, by its identifier: a message names a file by its identifier alone. */
const known = new Map<string, FileView>()

function useFile(room: string, id: string): FileView | null {
  const client = useWicaClient()
  const [found, setFound] = useState(() => known.get(id) ?? null)
  useEffect(() => {
    if (found !== null) return
    let left = false
    void client.files(room).then((answer) => {
      if (!answer.ok) return
      for (const file of answer.value.files) known.set(file.id, file)
      if (!left) setFound(known.get(id) ?? null)
    })
    return () => {
      left = true
    }
  }, [client, room, id, found])
  return found
}

function SentFile(props: { readonly room: string; readonly part: FilePart; readonly id: string }) {
  const t = useWords()

  const { room, part, id } = props
  const client = useWicaClient()
  const place = useShelfPlace()
  const file = useFile(room, id)
  const name = file?.name ?? t('conversation:file2')
  return (
    <WebView role="listitem" style={classes('wica-sent-file')}>
      {part.mediaType.startsWith('image/') ? (
        <KeptImage file={id} mediaType={part.mediaType} label={name} />
      ) : (
        <Paper kind="file" className="wica-attached-paper" />
      )}
      <WebView style={classes('wica-sent-file-line')}>
        <WebText style={classes('wica-attached-words')}>
          <OutLink href={client.fileAddress(id)}>
            <WebText style={classes('wica-attached-name')}>{name}</WebText>
          </OutLink>
          {file === null ? null : (
            <WebText style={classes('wica-attached-size')}>{sizeWords(file.size)}</WebText>
          )}
        </WebText>
        {place === null || place.room !== room ? null : (
          <KeepOnShelf
            place={place}
            source={`file:${id}`}
            label={t('conversation:keepThisFileOnTheShelf')}
            keep={() => client.keepFile(room, id)}
          />
        )}
      </WebView>
    </WebView>
  )
}

export function SentFiles(props: { readonly room: string; readonly parts: readonly Part[] }) {
  const t = useWords()

  if (props.parts.length === 0) return null
  return (
    <WebView
      role="list"
      aria-label={t('conversation:filesOfThisMessage')}
      style={classes('wica-sent-files')}
    >
      {props.parts.map((part, at) => {
        const id = part.type === 'file' ? fileOfUri(part.uri) : null
        return part.type !== 'file' || id === null ? (
          <WebView role="listitem" key={at}>
            <Parts parts={[part]} />
          </WebView>
        ) : (
          <SentFile key={id} room={props.room} part={part} id={id} />
        )
      })}
    </WebView>
  )
}
