// The parts of a message other than its words: text a tool returned, images and files.

import { useWords } from '../language/i18n.ts'
import { Words } from '../language/Words.tsx'
import type { Part } from '@workers-intelligence-commons/wica-client'
import { fileOfUri } from '@workers-intelligence-commons/wica-client/api'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect, useState } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import { OutLink } from '../Link.tsx'
import { Help, Ledger, Stack } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'

type FilePart = Extract<Part, { type: 'file' }>

/** The address of `blob` that holds its bytes, as an image of `mediaType`. */
const inAddress = (blob: Blob, mediaType: string) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => resolve(String(reader.result)))
    reader.addEventListener('error', () => reject(reader.error ?? new Error('unreadable')))
    reader.readAsDataURL(new Blob([blob], { type: mediaType }))
  })

function Shown(props: { readonly uri: string; readonly label: string }) {
  return (
    <Image
      source={{ uri: props.uri }}
      style={styles.image}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
      accessibilityLabel={props.label}
    />
  )
}

/** An image kept with the conversation's files. It is drawn as an image only, so nothing in it runs. */
export function KeptImage(props: {
  readonly file: string
  readonly mediaType: string
  readonly label: string
}) {
  const t = useWords()

  const client = useWicaClient()
  const { file, mediaType } = props
  const [uri, setUri] = useState<string | 'unread' | null>(null)
  useEffect(() => {
    let gone = false
    void (async () => {
      const read = await client.file(file)
      const address = read.ok ? await inAddress(read.value, mediaType).catch(() => null) : null
      if (!gone) setUri(address ?? 'unread')
    })()
    return () => {
      gone = true
    }
  }, [client, file, mediaType])
  if (uri === null) return <View style={styles.image} aria-busy accessibilityLabel={props.label} />
  if (uri !== 'unread') return <Shown uri={uri} label={props.label} />
  return (
    <Help>
      <Words
        of="conversation:thisImageCouldNotBeShown"
        parts={{ a: <OutLink href={client.fileAddress(file)} /> }}
      />
    </Help>
  )
}

function FileLink({ part }: { readonly part: FilePart }) {
  const t = useWords()

  const client = useWicaClient()
  const kept = fileOfUri(part.uri)
  return (
    <OutLink href={kept === null ? part.uri : client.fileAddress(kept)}>
      {t('conversation:file', { mediaType: part.mediaType })}
    </OutLink>
  )
}

export function Parts({ parts }: { readonly parts: readonly Part[] }) {
  const t = useWords()

  if (parts.length === 0) return null
  const images = parts.filter((p) => p.type === 'file' && p.mediaType.startsWith('image/'))
  return (
    <Stack gap={space[2]}>
      {parts.map((p, i) => {
        if (p.type === 'text') return <Ledger key={i}>{p.text}</Ledger>
        const kept = fileOfUri(p.uri)
        if (!p.mediaType.startsWith('image/') || (kept === null && !p.uri.startsWith('data:')))
          return <FileLink key={i} part={p} />
        const label = t('conversation:imageOf', {
          count: images.length,
          index: images.indexOf(p) + 1,
        })
        return kept === null ? (
          <Shown key={i} uri={p.uri} label={label} />
        ) : (
          <KeptImage key={i} file={kept} mediaType={p.mediaType} label={label} />
        )
      })}
    </Stack>
  )
}

const styles = StyleSheet.create({
  image: { width: 320, height: 240, maxWidth: '100%' },
})
