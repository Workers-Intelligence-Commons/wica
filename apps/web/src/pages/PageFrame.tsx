// The one closed frame that shows every page Wica did not write (ADR 0059): a page a Wicamarade
// wrote, and a page a Connector's call brought. Nothing else in the interface makes a frame, which a
// check holds, so this is the one place to secure.
//
// The frame gives the page no identity: the browser shows it as a document of no address, so it
// reads neither the interface, nor Wica's cookies, nor what Wica keeps in the browser. Its content
// policy, written at its top, lets it reach only what Wica kept for it, and the interface's own
// policy keeps it from going to another address. A browser that cannot also close direct
// connections between computers shows the page without its scripts until the person lets them run.
// Everything a page asks goes through the handlers below, then Wica's server and its rules; what
// needs the person is asked here, outside the frame, where the page cannot draw.

import { say, useWords } from '../language/i18n.ts'
import { useStill } from '../ui/still.ts'
import { Button, Question } from '@workers-intelligence-commons/components'
import {
  type McpAppFailure,
  openPage,
  type Page,
  type PageHandlers,
  PostMessageTransport,
} from '@workers-intelligence-commons/harness/mcp/page'
import type { PageAddresses, PageAnswer } from '@workers-intelligence-commons/wica-client/api'
import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { holdStill, reveal } from '../conversation/in-sight.ts'
import { Approval, type CallDecision } from '../conversation/Question.tsx'
import { describe } from '../failures.ts'
import { basePath } from '../navigation.ts'
import { useShelfPlace } from '../shelf/place.ts'
import { KeepPage } from '../shelf/KeepPage.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Help } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { WICA_VERSION } from '../version.ts'
import { browserActivation, pageLimits } from './limits.ts'
import type { ShownPage } from './pages.ts'
import { browserStorage, hasLetRun, letRun } from './let-run.ts'
import { framedDocument, pagePolicy } from './policy.ts'

/** The height of a page that has not said its own, and the most a page takes in the stream. */
const FIRST_HEIGHT = 360
const LOWEST = 80
const HIGHEST = 640
/** The most a kept page takes: it stands alone where it is open, which scrolls. */
const HIGHEST_KEPT = 4000

/** What the frame forbids the page, besides what having no identity already forbids. */
const DENIED = [
  'camera',
  'microphone',
  'geolocation',
  'clipboard-read',
  'clipboard-write',
  'display-capture',
  'fullscreen',
  'payment',
  'usb',
  'serial',
  'bluetooth',
]
  .map((feature) => `${feature} 'none'`)
  .join('; ')

/**
 * The frame's own document, at the interface's address. A page with scripts goes through it, since
 * a frame given its page directly would inherit the interface's policy, which runs no script of a
 * page. A page without scripts goes in directly: the interface's policy then only narrows it.
 */
const FRAME_FILE = () => `${basePath()}/page-frame.html`

/** Loads the frame's own document in `frame`; resolves once it listens for its page. */
function loadFrame(frame: HTMLIFrameElement): Promise<void> {
  return new Promise((resolve) => {
    frame.addEventListener('load', () => resolve(), { once: true })
    frame.src = FRAME_FILE()
  })
}
/**
 * A closed frame: no identity, and scripts only when `runs`. A new frame is made when the scripts
 * are let run, since a frame's sandbox holds only from its next page.
 */
function makeFrame(runs: boolean, title: string): HTMLIFrameElement {
  const frame = document.createElement('iframe')
  frame.className = 'wica-page-frame'
  frame.title = title
  frame.setAttribute('sandbox', runs ? 'allow-scripts' : '')
  frame.setAttribute('allow', DENIED)
  frame.setAttribute('referrerpolicy', 'no-referrer')
  return frame
}

const handOver = (frame: HTMLIFrameElement, document: string) =>
  // The frame has no identity, so no address names it; only its own document reads this.
  frame.contentWindow?.postMessage({ wicaPage: document }, '*')

// ---------------------------------------------------------------------------------------------
// Whether this browser closes every way out

/**
 * A page that tries to open a direct connection to another computer, with the policy every page
 * gets: it says `closed` when the browser refuses, and `open` when it gathers a way to connect.
 */
// no translation: a script.
const PROBE = `<script>
const say = (word) => parent.postMessage(word, '*')
try {
  if (typeof RTCPeerConnection !== 'function') say('closed')
  else {
    const peer = new RTCPeerConnection({ iceServers: [] })
    peer.createDataChannel('probe')
    peer.onicecandidate = (event) => say(event.candidate ? 'open' : 'closed')
    peer.createOffer().then((offer) => peer.setLocalDescription(offer)).catch(() => say('closed'))
  }
} catch (error) {
  say('closed')
}
</script>`

/** How long the probe may take; a browser that says nothing by then counts as open. */
const PROBE_MS = 3_000

let closing: Promise<boolean> | null = null

/**
 * Whether this browser closes every way out of the frame that its policy and the interface's do not
 * already close, asked once per page load. Chrome, for one, does not close direct connections.
 */
export function closesEveryWay(): Promise<boolean> {
  closing ??= new Promise<boolean>((resolve) => {
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.setAttribute('allow', DENIED)
    frame.setAttribute('aria-hidden', 'true')
    // no translation: hidden from everyone.
    frame.title = 'A check of this browser'
    frame.style.display = 'none'
    let timer: ReturnType<typeof setTimeout> | undefined
    const done = (closed: boolean) => {
      clearTimeout(timer)
      removeEventListener('message', heard)
      frame.remove()
      resolve(closed)
    }
    const heard = (event: MessageEvent) => {
      if (event.source === frame.contentWindow) done(event.data === 'closed')
    }
    addEventListener('message', heard)
    timer = setTimeout(() => done(false), PROBE_MS)
    document.body.append(frame)
    void loadFrame(frame).then(() => handOver(frame, framedDocument(PROBE, pagePolicy(null))))
  })
  return closing
}

function useClosesEveryWay(): boolean | null {
  const [closes, setCloses] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    void closesEveryWay().then((value) => {
      if (live) setCloses(value)
    })
    return () => {
      live = false
    }
  }, [])
  return closes
}

// ---------------------------------------------------------------------------------------------
// The page's document

type Loaded =
  | { readonly state: 'loading' }
  | { readonly state: 'failed'; readonly text: string }
  | {
      readonly state: 'ready'
      readonly html: string
      /** The addresses it reaches; `null` for none, as a page a Wicamarade wrote. */
      readonly addresses: PageAddresses | null
      /** Who made it, as the frame's edge names it. */
      readonly by: string
    }

/** The page's document: as the Wicamarade wrote it, or read from the Connector's server. */
function usePage(conversationId: string, page: ShownPage, maker: string): Loaded {
  const client = useWicaClient()
  const [loaded, setLoaded] = useState<Loaded>(
    page.kind === 'agent'
      ? { state: 'ready', html: page.html, addresses: null, by: maker }
      : { state: 'loading' },
  )
  useEffect(() => {
    if (page.kind !== 'connector') return
    let live = true
    void client.readPage(conversationId, page.callId).then((read) => {
      if (!live) return
      if (!read.ok) setLoaded({ state: 'failed', text: describe(read.failure) })
      else if ('failure' in read.value) setLoaded({ state: 'failed', text: say('pages:unread') })
      else
        setLoaded({
          state: 'ready',
          html: read.value.page.html,
          addresses: read.value.page.csp,
          by: read.value.page.by,
        })
    })
    return () => {
      live = false
    }
  }, [client, conversationId, page.kind, page.callId])
  return loaded
}

// ---------------------------------------------------------------------------------------------
// The frame

/** What waits for the person outside the frame: a call to agree to, or an address to open. */
type Asking =
  | {
      readonly kind: 'call'
      readonly tool: string
      readonly input: Record<string, unknown>
      readonly answer: (decision: CallDecision) => void
    }
  | { readonly kind: 'link'; readonly url: string; readonly answer: (open: boolean) => void }

const isFailure = (value: unknown): value is McpAppFailure =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { _tag?: unknown })._tag === 'string'

/** The words a page receives for what Wica's server answered. */
function answered(answer: PageAnswer): Awaited<ReturnType<NonNullable<PageHandlers['server']>>> {
  if ('result' in answer) return answer.result as never
  if ('refused' in answer) return { refused: answer.refused }
  if ('failure' in answer) {
    const { failure } = answer
    return isFailure(failure)
      ? (failure as McpAppFailure)
      : // no translation: the page reads it, and no person does.
        { refused: 'The server did not answer.' }
  }
  // no translation: the page reads it, and no person does.
  return { refused: 'The person did not agree.' }
}

const themeNow = () =>
  matchMedia('(prefers-color-scheme: dark)').matches ? ('dark' as const) : ('light' as const)

export function PageFrame(props: {
  readonly conversationId: string
  readonly page: ShownPage
  /** The Wicamarade whose call showed the page. */
  readonly maker: string
  /**
   * Whether the page is the newest thing in the conversation: the room then brings its top into
   * view once it is drawn, so that the person finds who made it and "Let it run" and not the empty
   * end of a frame taller than their screen.
   */
  readonly newest?: boolean
  /** Whether the reply that shows it goes on, which may still move the page. */
  readonly running?: boolean
  /** For a page kept on the shelf: how what it says is sent, and the frame is as tall as it asks. */
  readonly kept?: (message: {
    readonly text: string
    readonly id: string
  }) => ReturnType<WicaClient['sendFromPage']>
}) {
  const t = useWords()
  const { conversationId, page, maker, kept } = props
  const shelf = useShelfPlace()
  const client = useWicaClient()
  const loaded = usePage(conversationId, page, maker)
  const closes = useClosesEveryWay()
  const choice = `${conversationId}/${page.callId}`
  const [allowed, setAllowed] = useState(() => hasLetRun(browserStorage(), choice))
  const [closed, setClosed] = useState(false)
  const [height, setHeight] = useState(FIRST_HEIGHT)
  const [asking, setAsking] = useState<Asking | null>(null)
  const sheet = useRef<HTMLElement | null>(null)
  const holder = useRef<HTMLElement | null>(null)
  const frame = useRef<HTMLIFrameElement | null>(null)
  const shown = useRef<Page | null>(null)
  const runs = closes === true || allowed
  const limits = useMemo(() => pageLimits(browserActivation), [])

  const html = loaded.state === 'ready' ? loaded.html : null
  const addresses = loaded.state === 'ready' ? loaded.addresses : null
  const by = loaded.state === 'ready' ? loaded.by : maker
  const data = page.kind === 'agent' ? page.data : null

  // The page goes into the frame only once the bridge listens, so its first message is heard.
  useEffect(() => {
    const host = holder.current
    if (html === null || closed || closes === null || host === null) return
    const document = framedDocument(html, pagePolicy(addresses))
    const element = makeFrame(
      runs,
      page.kind === 'agent' ? t('pages:madeBy', { name: by }) : t('pages:from', { name: by }),
    )
    element.style.height = `${height}px`
    host.append(element)
    frame.current = element
    const removed = () => {
      element.remove()
      frame.current = null
    }
    if (!runs) {
      element.srcdoc = document
      return removed
    }
    let live = true
    const ask = <T,>(asked: (answer: (value: T) => void) => Asking) =>
      new Promise<T>((resolve) =>
        setAsking(
          asked((value) => {
            setAsking(null)
            resolve(value)
          }),
        ),
      )
    const handlers: PageHandlers = {
      async message({ content }) {
        if (!limits.message())
          // no translation: the page reads it, and no person does.
          return { refused: 'A page sends one message each time the person acts in it.' }
        const text = content
          .flatMap((part) => (part.type === 'text' ? [part.text] : []))
          .join('\n')
          .trim()
        // no translation: the page reads it, and no person does.
        if (text === '') return { refused: 'The page sent no words.' }
        const message = { text, id: crypto.randomUUID() }
        const sent = await (kept === undefined
          ? client.sendFromPage(conversationId, page.callId, message)
          : kept(message))
        return sent.ok ? undefined : { refused: describe(sent.failure) }
      },
      async openLink(url) {
        // no translation: the page reads it, and no person does.
        if (!/^https?:\/\//iu.test(url)) return { refused: 'Wica opens only web addresses.' }
        const open = await ask<boolean>((answer) => ({ kind: 'link', url, answer }))
        // no translation: the page reads it, and no person does.
        if (!open) return { refused: 'The person did not open it.' }
        globalThis.open(url, '_blank', 'noopener,noreferrer')
        return undefined
      },
      sizeChanged({ height: asked }) {
        if (asked !== undefined)
          setHeight(
            Math.min(
              kept === undefined ? HIGHEST : HIGHEST_KEPT,
              Math.max(LOWEST, Math.ceil(asked)),
            ),
          )
      },
      requestTeardown() {
        setClosed(true)
      },
      ...(page.kind === 'connector'
        ? {
            async server(request) {
              const { acted, allowed: may } = limits.call()
              // no translation: the page reads it, and no person does.
              if (!may) return { refused: 'The page asked too much before the person acted in it.' }
              const send = (agreed: boolean) =>
                client.passPageRequest(conversationId, page.callId, {
                  request,
                  ...(agreed ? { agreed } : {}),
                })
              const first = await send(false)
              if (!first.ok) return { refused: describe(first.failure) }
              if (!('ask' in first.value)) return answered(first.value)
              // A call that needs the person waits until they acted in the page, then asks them here.
              // no translation: the page reads it, and no person does.
              if (!acted) return { refused: 'The person has to act in the page first.' }
              const { tool, input } = first.value.ask
              const decision = await ask<CallDecision>((answer) => ({
                kind: 'call',
                tool,
                input,
                answer,
              }))
              if (decision.answer !== 'allow') return { refused: decision.reason }
              const agreed = await send(true)
              return agreed.ok ? answered(agreed.value) : { refused: describe(agreed.failure) }
            },
          }
        : {}),
    }
    const call =
      page.kind === 'connector'
        ? { tool: page.tool, input: page.input, result: page.result }
        : {
            tool: { name: 'show_page', inputSchema: { type: 'object' } },
            input: {},
            result: { content: [], ...(data === null ? {} : { structuredContent: data }) },
          }
    const opening = loadFrame(element).then(() => {
      const window = element.contentWindow
      if (!live || window === null) return null
      return openPage({
        channel: new PostMessageTransport(window, window),
        host: { name: 'Wica', version: WICA_VERSION },
        context: { theme: themeNow(), displayMode: 'inline', platform: 'web' },
        call: call as never,
        handlers,
      })
    })
    void opening.then((opened) => {
      if (opened === null) return
      if (!live) {
        void opened.close()
        return
      }
      shown.current = opened
      handOver(element, document)
    })
    return () => {
      live = false
      setAsking(null)
      void shown.current?.close()
      shown.current = null
      removed()
    }
    // The page is shown again only when what it is or how it runs changes; new data and a new
    // height go below.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [html, addresses, by, runs, closed, closes, client, conversationId, page.callId, page.kind])

  useEffect(() => {
    if (frame.current !== null) frame.current.style.height = `${height}px`
  }, [height])

  // Once the newest page is drawn, its top comes into view, once.
  const brought = useRef(false)
  // It waits for the frame itself, which makes the sheet as tall as it will be.
  const ready = loaded.state === 'ready' && closes !== null
  useEffect(() => {
    if (!ready || props.newest !== true || brought.current) return
    brought.current = true
    reveal(sheet.current)
  }, [ready, props.newest])

  // Its buttons show once it is where it stays, so that none leaves from under a press.
  const placed = useStill(sheet, !ready)

  // While the person can act in the page, what changes above it does not move it under their hand.
  useEffect(
    () => (ready && !closed && holder.current !== null ? holdStill(holder.current) : undefined),
    [ready, closed],
  )

  // New data from the Wicamarade reaches the page as a new result.
  // The same ones, read again, would have it draw itself anew and lose what the person ticked in it.
  const written = data === null ? null : JSON.stringify(data)
  useEffect(() => {
    if (written === null) return
    const structuredContent = JSON.parse(written)
    shown.current?.showResult({ content: [], structuredContent } as never)
  }, [written])

  if (closed)
    return (
      <WebView style={classes('wica-page wica-page-closed')}>
        <Help>{t('pages:closed', { name: by })}</Help>
        <Button variant="quiet" label={t('pages:showAgain')} onClick={() => setClosed(false)} />
      </WebView>
    )
  return (
    <WebView ref={sheet as never} style={classes(`wica-page${placed ? '' : ' wica-page-moving'}`)}>
      <WebView style={classes('wica-page-edge')}>
        <WebText style={classes('wica-page-by')}>
          {page.kind === 'agent' ? t('pages:madeBy', { name: by }) : t('pages:from', { name: by })}
        </WebText>
        {kept === undefined && page.kind === 'agent' && shelf !== null ? (
          <KeepPage
            conversationId={conversationId}
            callId={page.callId}
            place={shelf}
            waits={!placed || props.running === true}
          />
        ) : null}
        {kept === undefined ? (
          <IconButton
            icon="x"
            label={t('pages:close')}
            tip="left"
            onPress={() => setClosed(true)}
          />
        ) : null}
      </WebView>
      {asking?.kind === 'call' ? (
        <Approval
          tool={asking.tool}
          input={asking.input}
          from={t('pages:asks', { name: by })}
          onDecide={async (decision) => asking.answer(decision)}
        />
      ) : null}
      {asking?.kind === 'link' ? (
        <Question
          from={t('pages:asks', { name: by })}
          question={t('pages:openAddress', { url: asking.url })}
          actions={
            <>
              <Button
                variant="primary"
                label={t('pages:open')}
                onClick={() => asking.answer(true)}
              />
              <Button label={t('pages:stay')} onClick={() => asking.answer(false)} />
            </>
          }
        />
      ) : null}
      {closes === false && !allowed && loaded.state === 'ready' ? (
        <WebView style={classes('wica-page-still')}>
          <Help>{t('pages:noScripts')}</Help>
          <Button
            variant="quiet"
            label={t('pages:letRun')}
            onClick={() => {
              letRun(browserStorage(), choice)
              setAllowed(true)
            }}
          />
        </WebView>
      ) : null}
      {loaded.state === 'failed' ? <Help>{loaded.text}</Help> : null}
      {loaded.state === 'loading' ? <Help>{t('pages:opening')}</Help> : null}
      {loaded.state === 'ready' && closes !== null ? (
        <WebView ref={holder as never} style={classes('wica-page-holder')} />
      ) : null}
    </WebView>
  )
}
