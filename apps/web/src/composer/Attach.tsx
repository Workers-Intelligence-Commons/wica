// Adding a photo or a file to a message: the paperclip and, where a finger is the way to point, the
// camera, both in the field's own row; pasting; and dropping a file anywhere on the page. What was
// added lies over the field, where one press takes it back.

import { useWords } from '../language/i18n.ts'
import { Button } from '@workers-intelligence-commons/components'
import { Paper } from '@workers-intelligence-commons/wica-crab'
import { type RefObject, useEffect, useState } from 'react'
import { Image, type ImageStyle } from 'react-native'
import { IconButton } from '../ui/IconButton.tsx'
import { sizeWords } from '../ui/size-words.ts'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { type Attached, attach, detach } from './attached.ts'

const FINGER = '(pointer: coarse)'

/** Has the person choose files, or take a photo, for the message of `place`. */
function choose(place: string, photo: boolean) {
  const input = document.createElement('input')
  input.type = 'file'
  if (photo) {
    input.accept = 'image/*'
    input.setAttribute('capture', 'environment')
  } else input.multiple = true
  input.addEventListener('change', () => attach(place, input.files ?? []))
  input.click()
}

/** The buttons in the row of the field. */
export function AttachButtons(props: { readonly place: string }) {
  const t = useWords()

  const [finger] = useState(() => matchMedia(FINGER).matches)
  return (
    <WebView style={classes('wica-attach')}>
      <IconButton
        icon="paperclip"
        label={t('composer:addAPhotoOrAFile')}
        onPress={() => choose(props.place, false)}
      />
      {finger ? (
        <WebPressable
          role="button"
          aria-label={t('composer:takeAPhoto')}
          onPress={() => choose(props.place, true)}
          style={classes('wica-attach-photo wic-focus')}
        >
          <WebText style={classes('wica-attach-word')}>{t('composer:photo')}</WebText>
        </WebPressable>
      ) : null}
    </WebView>
  )
}

const filesOf = (data: DataTransfer | null) => Array.from(data?.files ?? [])

/** Takes what is pasted in `zone` and what is dropped anywhere on the page, and whether one comes. */
export function useDropped(zone: RefObject<unknown>, place: string | undefined): boolean {
  const [comes, setComes] = useState(false)
  useEffect(() => {
    const element = zone.current as HTMLElement | null
    if (element === null || place === undefined) return
    const paste = (event: ClipboardEvent) => {
      const files = filesOf(event.clipboardData)
      // What is copied from a text editor comes as words and as a picture of them.
      if (files.length === 0 || event.clipboardData?.types.includes('text/plain')) return
      event.preventDefault()
      attach(place, files)
    }
    // no translation: the browser names what is dragged so.
    const isFile = (event: DragEvent) => event.dataTransfer?.types.includes('Files') === true
    const over = (event: DragEvent) => {
      if (!isFile(event)) return
      event.preventDefault()
      setComes(true)
    }
    const leave = (event: DragEvent) => {
      if (event.relatedTarget === null) setComes(false)
    }
    const drop = (event: DragEvent) => {
      if (!isFile(event)) return
      event.preventDefault()
      setComes(false)
      attach(place, filesOf(event.dataTransfer))
      element.querySelector<HTMLElement>('.wic-composer-field')?.focus({ preventScroll: true })
    }
    element.addEventListener('paste', paste)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      element.removeEventListener('paste', paste)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [zone, place])
  return comes
}

/** What was added, over the field, with the way to send it alone while no word is written. */
export function AttachedFiles(props: {
  readonly place: string
  readonly files: readonly Attached[]
  /** Sends them without a word; absent while there are words, which take them along. */
  readonly onSend: (() => Promise<unknown>) | undefined
}) {
  const t = useWords()

  const [sending, setSending] = useState(false)
  if (props.files.length === 0) return null
  return (
    <WebView style={classes('wica-attached')}>
      <WebView
        role="list"
        aria-label={t('composer:addedToYourMessage')}
        style={classes('wica-attached-list')}
      >
        {props.files.map((one) => (
          <WebView key={one.id} role="listitem" style={classes('wica-attached-one')}>
            {one.picture === null ? (
              <Paper kind="file" className="wica-attached-paper" />
            ) : (
              <Image
                source={{ uri: one.picture }}
                style={classes('wica-attached-picture') as ImageStyle}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
              />
            )}
            <WebView style={classes('wica-attached-words')}>
              <WebText style={classes('wica-attached-name')}>{one.file.name}</WebText>
              <WebText style={classes('wica-attached-size')}>{sizeWords(one.file.size)}</WebText>
            </WebView>
            <IconButton
              icon="x"
              label={t('composer:takeItOffTheMessage')}
              onPress={() => detach(props.place, [one])}
            />
          </WebView>
        ))}
      </WebView>
      {props.onSend === undefined ? null : (
        <Button
          variant="ink"
          busy={sending}
          onClick={() => {
            setSending(true)
            void props.onSend?.().finally(() => setSending(false))
          }}
          label={t('composer:sendWithoutWords')}
        />
      )}
    </WebView>
  )
}
