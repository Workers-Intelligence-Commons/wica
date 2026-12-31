// Dictating a message (ADR 0103): one press starts, one press ends, and the words come in the field,
// where the person corrects them before sending. Shown only where someone's access can do it.

import { useWords } from '../language/i18n.ts'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { addWords, withWordsAfter } from '../composer/field.ts'
import { draftOf, keepDraft } from '../conversation/kept.ts'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import {
  canRecord,
  holdMicrophone,
  record,
  type Recorder,
  SECONDS_MAX,
  useMicrophone,
} from './record.ts'
import { useVoice, type VoiceAt } from './voice.ts'

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

type State = 'still' | 'asking' | 'recording' | 'writing'

export function Dictate(props: { readonly at: VoiceAt; readonly place: string }) {
  const t = useWords()

  const { at, place } = props
  const { dictates } = useVoice(at)
  const client = useWicaClient()
  const notice = useNotice()
  const microphone = useMicrophone()
  const [state, setState] = useState<State>('still')
  const [seconds, setSeconds] = useState(0)
  const recorder = useRef<Recorder | null>(null)
  const here = useRef(true)

  const begin = async () => {
    setState('asking')
    try {
      const started = await record(SECONDS_MAX)
      // The person left while their browser asked for the microphone.
      if (!here.current) return started.cancel()
      recorder.current = started
      setSeconds(0)
      setState('recording')
    } catch {
      setState('still')
      notice({
        text: t('composer:yourBrowserDoesNotLetWica'),
        warn: true,
      })
    }
  }
  const end = useCallback(async () => {
    const { current } = recorder
    if (current === null) return
    recorder.current = null
    setState('writing')
    const wrong = (text: string) => notice({ text, warn: true })
    try {
      const said = await current.stop()
      const written = said && (await client.dictate(at.room, at.organizationId, said))
      if (written === null) wrong(t('composer:nothingWasHeardTryAgainA'))
      else if (!written.ok) wrong(describe(written.failure))
      else if (written.value.text === '') wrong(t('composer:noWordWasHeardTryAgain'))
      // The person may be elsewhere by now: their words wait in the field they were for.
      else if (here.current) addWords(place, written.value.text)
      else keepDraft(place, withWordsAfter(draftOf(place), written.value.text, false))
    } catch {
      wrong(t('composer:yourBrowserCouldNotReadWhat'))
    }
    setState('still')
  }, [client, at.room, at.organizationId, place, notice])
  const forget = useCallback(() => {
    recorder.current?.cancel()
    recorder.current = null
    setState('still')
  }, [])

  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
      recorder.current?.cancel()
      recorder.current = null
    }
  }, [])
  const holds = state === 'asking' || state === 'recording'
  useEffect(() => (holds ? holdMicrophone('dictates') : undefined), [holds])
  useEffect(() => {
    if (state !== 'recording') return
    const from = Date.now()
    const timer = setInterval(() => {
      const passed = Math.floor((Date.now() - from) / 1000)
      setSeconds(passed)
      if (passed >= SECONDS_MAX) void end()
    }, 250)
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      forget()
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      clearInterval(timer)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [state, end, forget])

  if (!dictates || !canRecord() || microphone === 'talks') return null
  const records = state === 'recording'
  return (
    <WebView style={classes('wica-dictate')}>
      <IconButton
        icon={records ? 'stop' : 'microphone'}
        label={records ? t('composer:stopAndWriteItDown') : t('composer:dictate')}
        busy={state === 'asking' || state === 'writing'}
        onPress={() => void (records ? end() : begin())}
      />
      {records ? (
        <>
          <WebText style={classes('wica-dictate-time')} aria-hidden>
            {clock(seconds)}
          </WebText>
          <IconButton icon="x" label={t('composer:forgetWhatISaid')} onPress={forget} />
        </>
      ) : null}
      <WebText role="status" style={classes('wica-hidden')}>
        {records
          ? t('composer:recording')
          : state === 'writing'
            ? t('composer:writingDownWhatYouSaid')
            : ''}
      </WebText>
    </WebView>
  )
}
