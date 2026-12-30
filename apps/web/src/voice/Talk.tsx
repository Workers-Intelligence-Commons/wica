// Talking out loud with a Wicamarade (ADR 0106): one press starts, then each thing the person says
// leaves once they fall silent, the answer is read aloud, and it listens again until one press stops
// it. It stops by itself, and says why, as soon as what is said would not be answered.

import { useWords } from '../language/i18n.ts'
import type { ClientFailure } from '@workers-intelligence-commons/wica-client'
import { useConnection, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect, useRef, useState } from 'react'
import { addWords, withWordsAfter } from '../composer/field.ts'
import { draftOf, keepDraft } from '../conversation/kept.ts'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { useReplaced } from '../ui/replaced.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import type { Came, Said } from './came.ts'
import { type Ear, openEar } from './ear.ts'
import { canRecord, holdMicrophone, useMicrophone } from './record.ts'
import { hush, readAloud, useHeard, useVoice } from './voice.ts'

/** What it does now; `opens` until the browser gives the microphone. */
type Doing = 'opens' | 'listens' | 'writes' | 'waits' | 'reads'

export function Talk(props: {
  readonly room: string
  /** The name of the Wicamarade. */
  readonly who: string
  /** Why nothing said now would be answered, in words; `null` when it would. */
  readonly cannot: string | null
  readonly onSend: (
    text: string,
  ) => Promise<
    | { readonly ok: true; readonly value: Said }
    | { readonly ok: false; readonly failure: ClientFailure }
  >
  /** What came of a message; `null` while its answer may still come. */
  readonly came: (said: Said) => Came | null
}) {
  const t = useWords()

  const { room } = props
  const { dictates, reads } = useVoice({ room, organizationId: null })
  const client = useWicaClient()
  const notice = useNotice()
  const connection = useConnection()
  const microphone = useMicrophone()
  const heard = useHeard()
  const [doing, setDoing] = useState<Doing | null>(null)
  const on = doing !== null
  const latest = useRef(props)
  latest.current = props
  const talk = useRef<AbortController | null>(null)
  /** Looks again whether the answer came. */
  const look = useRef<(() => void) | null>(null)
  const skipped = useRef(false)
  /** The answer it reads now. */
  const reading = useRef<string | null>(null)
  const here = useRef(true)
  const box = useRef<unknown>(null)

  /** Stops, and releases the microphone. `why`: it stopped by itself, for this reason. */
  const stop = (why: string | null) => {
    const { current } = talk
    if (current === null) return
    talk.current = null
    setDoing(null)
    current.abort(why)
    if (why !== null) notice({ text: t('composer:noLongerListening', { why }), warn: true })
  }

  /** Words that were said and did not leave wait in the field. */
  const keep = (words: string) => {
    if (words === '') return
    if (here.current) addWords(room, words)
    else keepDraft(room, withWordsAfter(draftOf(room), words, false))
  }

  /** What came of `said`, or `null` once the talk stopped. */
  const answerTo = (said: Said, signal: AbortSignal) =>
    new Promise<Came | null>((resolve) => {
      const again = () => {
        const came = signal.aborted ? null : latest.current.came(said)
        if (came === null && !signal.aborted) return
        look.current = null
        resolve(came)
      }
      look.current = again
      signal.addEventListener('abort', again, { once: true })
      again()
    })
  useEffect(() => look.current?.())

  /** Reads each answer in turn, until the person wants to speak. */
  const read = async (answers: readonly string[], signal: AbortSignal) => {
    skipped.current = false
    signal.addEventListener('abort', hush, { once: true })
    try {
      for (const item of answers) {
        if (signal.aborted || skipped.current) return
        reading.current = item
        setDoing('reads')
        const failure = await readAloud(client, room, item)
        if (failure !== null && !signal.aborted)
          stop(
            failure === 'unplayable' ? t('composer:yourBrowserCouldNotPlayThe') : describe(failure),
          )
      }
    } finally {
      reading.current = null
      signal.removeEventListener('abort', hush)
    }
  }

  /** One thing said, from the voice to the end of its answer. */
  const exchange = async (ear: Ear, signal: AbortSignal) => {
    setDoing('listens')
    const recording = await ear.sentence()
    if (recording === null || signal.aborted) return
    setDoing('writes')
    const written = await client.dictate(room, null, recording)
    if (!written.ok) return signal.aborted ? undefined : stop(describe(written.failure))
    const words = written.value.text.trim()
    // What stopped it since is only seen here once the page is drawn, so it is asked again.
    if (signal.aborted || latest.current.cannot !== null) return keep(words)
    if (words === '') return
    const sent = await latest.current.onSend(words)
    if (!sent.ok) {
      keep(words)
      return stop(describe(sent.failure))
    }
    if (signal.aborted) return
    setDoing('waits')
    const came = await answerTo(sent.value, signal)
    if (came === null) return
    if (came === 'failed') return stop(t('composer:couldNotAnswer', { who: latest.current.who }))
    await read(came.answers, signal)
  }

  const start = async () => {
    if (cannot !== null) return notice({ text: cannot, warn: true })
    hush()
    const over = new AbortController()
    const { signal } = over
    talk.current = over
    setDoing('opens')
    let ear: Ear
    try {
      ear = await openEar(signal, () => stop(t('composer:theMicrophoneStopped')))
    } catch {
      if (signal.aborted) return
      talk.current = null
      setDoing(null)
      over.abort(null)
      return notice({ text: t('composer:yourBrowserDoesNotLetWica'), warn: true })
    }
    try {
      while (!signal.aborted) await exchange(ear, signal)
      // It stopped by itself in the middle of a sentence, which the person need not say again.
      if (signal.reason === null) return
      const rest = await ear.rest()
      const written = rest && (await client.dictate(room, null, rest))
      if (written?.ok) keep(written.value.text.trim())
    } catch {
      stop(t('composer:yourBrowserCouldNotReadWhat'))
    }
  }

  // It would hear an answer the person listens to by themself.
  const hearsAnother = heard !== null && on && doing !== 'opens' && heard.item !== reading.current
  const cannot =
    props.cannot ??
    (connection === 'ok' ? null : t('failures:wicaDidNotAnswerCheckYour')) ??
    (hearsAnother ? t('composer:anotherAnswerIsRead') : null)
  useEffect(() => {
    if (on && cannot !== null) stop(cannot)
  }, [on, cannot])
  useEffect(() => (on ? holdMicrophone('talks') : undefined), [on])
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
      stop(null)
    }
  }, [])
  // The second press of a double click does not undo the first.
  useReplaced(on ? 'on' : 'off', () => (box.current instanceof Element ? box.current : null))

  if (!on && !(dictates && reads && canRecord())) return null
  const does = {
    opens: t('composer:oneMoment'),
    listens: t('composer:listening'),
    writes: t('composer:writingDownWhatYouSaid'),
    waits: t('composer:waitingForTheAnswer'),
    reads: t('composer:readingTheAnswer'),
  }
  return (
    <WebView ref={box as never} style={classes('wica-talk')}>
      <IconButton
        icon={on ? 'stop' : 'chat-circle-dots'}
        label={on ? t('composer:stopTalkingOutLoud') : t('composer:talkOutLoud')}
        disabled={microphone === 'dictates'}
        onPress={() => (on ? stop(null) : void start())}
      />
      <WebText role="status" style={classes(on ? 'wica-talk-does' : 'wica-hidden')}>
        {doing === null ? '' : does[doing]}
      </WebText>
      {doing === 'reads' ? (
        <IconButton
          icon="microphone"
          label={t('composer:stopReadingAndSpeak')}
          word={t('composer:speak')}
          onPress={() => {
            skipped.current = true
            hush()
          }}
        />
      ) : null}
    </WebView>
  )
}
