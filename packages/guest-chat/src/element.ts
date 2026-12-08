// `<wica-guest-chat>`: a small guest chat of Wica for the pages of other sites (ADR 0029). A site
// that the operator lists in `WICA_EMBED_ORIGINS` loads the script from Wica and places the element
// where the chat goes:
//
//   <script src="https://wica.example.org/embed/wica-guest-chat.js" defer></script>
//   <wica-guest-chat></wica-guest-chat>
//
// The visitor agrees to the count of their messages first, then holds one conversation at a time
// with Wica. "Continue on Wica" opens it on Wica, which keeps it. The key and the answer stay in
// the site's storage, under names of their own.

import {
  conversationStream,
  type ConversationEntry,
  createWicaClient,
  type GuestKeyView,
  type Item,
  type SharedStream,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { browserFingerprint, chatLines, GUEST_CONSENT, guestClient, writing } from './index.ts'

/** Wica's address: the one this script came from. */
const WICA = new URL(
  '/',
  (document.currentScript as HTMLScriptElement | null)?.src ?? location.href,
).origin

const STORED = 'wica-guest-chat'

type Saved = {
  readonly consent?: boolean
  readonly key?: GuestKeyView
  readonly conversation?: string | undefined
}

function saved(): Saved {
  try {
    return JSON.parse(localStorage.getItem(STORED) ?? '{}') as Saved
  } catch {
    return {}
  }
}

const save = (change: Saved) =>
  localStorage.setItem(STORED, JSON.stringify({ ...saved(), ...change }))

const STYLES = `
:host { display: block; font-family: Georgia, serif; color: #1c1a17; }
.sheet { display: flex; flex-direction: column; gap: 10px; padding: 14px; height: 100%;
  min-height: 320px; box-sizing: border-box; background: #f6f1e6; border: 1px solid #c9bfae; }
header { display: flex; align-items: center; gap: 8px; }
.title { font: 800 17px system-ui, sans-serif; margin: 0; }
.title b { color: #c0392b; }
.spacer { flex: 1; }
.log { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
.line { padding: 8px 10px; white-space: pre-wrap; line-height: 1.45; background: #fbf8f2; }
.line.you { align-self: flex-end; max-width: 85%; border: 1px solid #c9bfae; }
.line.failure { color: #a12a1e; }
.who { display: block; font-style: italic; font-size: 13px; color: #6b6358; }
.empty, .status { font-style: italic; color: #6b6358; margin: 0; }
.alert { color: #a12a1e; font-style: normal; font-weight: 700; }
form { display: flex; gap: 8px; }
textarea { flex: 1; font: inherit; padding: 8px; resize: vertical; border: 1px solid #8c8273;
  background: #fbf8f2; color: inherit; }
button, a.button { font: 700 14px system-ui, sans-serif; padding: 8px 12px; cursor: pointer;
  border: 0; background: #c0392b; color: #fff; text-decoration: none; }
button.quiet, a.quiet { background: none; color: #1c1a17; text-decoration: underline; }
button:disabled { opacity: 0.5; cursor: default; }
:focus-visible { outline: 3px solid #e0a32e; outline-offset: 2px; }
h3 { font: 800 16px system-ui, sans-serif; margin: 0 0 6px; }
p { margin: 0 0 8px; }
`

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  Object.assign(node, props)
  node.append(...children)
  return node
}

class WicaGuestChat extends HTMLElement {
  readonly #root = this.attachShadow({ mode: 'open' })
  #client: WicaClient | null = null
  #stream: { readonly shared: SharedStream; readonly stop: () => void } | null = null
  #sending = false

  #log = el('div', { className: 'log' })
  #status = el('p', { className: 'status' })
  #field = el('textarea', { placeholder: 'Your message', rows: 2 })
  #send = el('button', { type: 'submit', textContent: 'Send' })
  #form = el('form', {}, [this.#field, this.#send])
  #continue = el('a', { className: 'quiet', textContent: 'Continue on Wica', target: '_blank' })
  #restart = el('button', { className: 'quiet', type: 'button', textContent: 'New conversation' })

  connectedCallback() {
    if (this.#root.childElementCount > 0) return
    this.#log.setAttribute('role', 'log')
    this.#log.setAttribute('aria-live', 'polite')
    this.#status.setAttribute('aria-live', 'polite')
    this.#field.setAttribute('aria-label', 'Your message')
    this.#continue.rel = 'noopener'
    this.#restart.addEventListener('click', () => this.#newConversation())
    this.#root.append(
      el('style', { textContent: STYLES }),
      el('div', { className: 'sheet' }, [
        el('header', {}, [
          el('p', { className: 'title' }, ['Wi', el('b', { textContent: 'ca' })]),
          el('span', { className: 'spacer' }),
          this.#restart,
          this.#continue,
        ]),
        this.#log,
        this.#status,
        this.#form,
      ]),
    )
    this.#form.addEventListener('submit', (event) => {
      event.preventDefault()
      void this.#submit()
    })
    this.#field.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey) return
      event.preventDefault()
      void this.#submit()
    })
    void this.#open()
  }

  disconnectedCallback() {
    this.#stream?.stop()
    this.#stream = null
  }

  async #open() {
    this.#ready(false)
    const offered = await createWicaClient({ url: WICA }).embed()
    if (!offered.ok) return this.#notice('This site may not hold the chat of Wica.')
    const { consent } = saved()
    if (consent === undefined) return this.#askConsent()
    if (!consent) return this.#declined()
    const print = await browserFingerprint()
    let { key } = saved()
    if (key === undefined) {
      const made = await createWicaClient({ url: WICA }).createGuest()
      if (!made.ok) return this.#notice('Wica could not let you in as a guest. Try again later.')
      key = made.value
      save({ key })
    }
    this.#client = guestClient(WICA, key, print)
    const { conversation } = saved()
    if (conversation) this.#follow(conversation)
    else this.#draw([])
    this.#ready(true)
  }

  #askConsent() {
    const agree = el('button', { type: 'button', textContent: 'I agree' })
    const decline = el('button', { className: 'quiet', type: 'button', textContent: 'I decline' })
    agree.addEventListener('click', () => {
      save({ consent: true })
      void this.#open()
    })
    decline.addEventListener('click', () => {
      save({ consent: false })
      this.#declined()
    })
    this.#log.replaceChildren(
      el('section', {}, [
        el('p', {
          textContent:
            'You can talk to Wica here without an account. Wica forgets your conversations after 30 days without a message.',
        }),
        el('h3', { textContent: GUEST_CONSENT.title }),
        el('p', { textContent: GUEST_CONSENT.text }),
        el('div', {}, [agree, ' ', decline]),
      ]),
    )
  }

  #declined() {
    this.#ready(false)
    const again = el('button', {
      className: 'quiet',
      type: 'button',
      textContent: 'Change my answer',
    })
    again.addEventListener('click', () => this.#askConsent())
    this.#log.replaceChildren(
      el('p', {
        className: 'empty',
        textContent:
          'Without your agreement, Wica cannot count your messages, so the chat stays closed. You can still create an account on Wica.',
      }),
      el('div', {}, [
        el('a', { className: 'button', href: WICA, target: '_blank', textContent: 'Open Wica' }),
        ' ',
        again,
      ]),
    )
  }

  #notice(text: string) {
    this.#ready(false)
    this.#log.replaceChildren(el('p', { className: 'empty', textContent: text }))
  }

  #ready(on: boolean) {
    this.#field.disabled = !on
    this.#send.disabled = !on || this.#sending
    const { key, conversation } = saved()
    this.#continue.hidden = !on || key === undefined
    this.#restart.hidden = !on
    if (key)
      this.#continue.href = `${WICA}${conversation ? `/t/${encodeURIComponent(conversation)}` : '/'}#guest=${key.id}.${key.secret}`
  }

  #follow(conversationId: string) {
    this.#stream?.stop()
    const client = this.#client
    if (client === null) return
    const shared = client.stream(conversationStream(conversationId))
    const listening = shared.listen((event) => {
      if (event.type === 'status' && event.status === 'forbidden') {
        // The conversation was erased, or Wica took it over with the key: start afresh.
        save({ conversation: undefined })
        this.#stream?.stop()
        this.#stream = null
        this.#draw([])
        return
      }
      this.#draw(itemsOf(shared))
    })
    this.#stream = { shared, stop: () => listening.close() }
    this.#draw(itemsOf(shared))
  }

  #newConversation() {
    this.#stream?.stop()
    this.#stream = null
    save({ conversation: undefined })
    this.#status.textContent = ''
    this.#draw([])
    this.#ready(this.#client !== null)
    this.#field.focus()
  }

  async #submit() {
    const text = this.#field.value.trim()
    const client = this.#client
    if (!text || this.#sending || this.#field.disabled || client === null) return
    this.#sending = true
    this.#ready(true)
    this.#status.textContent = ''
    let { conversation } = saved()
    if (conversation === undefined) {
      const started = await client.startConversation()
      if (!started.ok) return this.#failed(started.failure._tag)
      conversation = started.value.id
      save({ conversation })
      this.#follow(conversation)
    }
    const sent = await client.send(conversation, { parts: [{ type: 'text', text }] })
    if (!sent.ok) return this.#failed(sent.failure._tag)
    this.#field.value = ''
    this.#sending = false
    this.#ready(true)
    this.#status.textContent = 'Wica is writing…'
  }

  #failed(tag: string) {
    this.#sending = false
    this.#ready(true)
    this.#status.replaceChildren(
      el('span', {
        className: 'alert',
        textContent:
          tag === 'DailyLimitReached'
            ? 'You sent your messages of the day. Come back tomorrow, or create an account on Wica.'
            : 'Wica did not take the message. Try again.',
      }),
    )
  }

  #draw(items: readonly Item[]) {
    const lines = chatLines(items)
    this.#log.replaceChildren(
      ...(lines.length === 0
        ? [el('p', { className: 'empty', textContent: 'Ask Wica anything.' })]
        : lines.map((line) =>
            el('div', { className: `line ${line.from}` }, [
              el('span', {
                className: 'who',
                textContent: line.from === 'you' ? 'you' : line.from === 'wica' ? 'Wica' : 'failed',
              }),
              line.text,
            ]),
          )),
    )
    if (!this.#status.querySelector('.alert'))
      this.#status.textContent = writing(items) ? 'Wica is writing…' : ''
    this.#log.scrollTop = this.#log.scrollHeight
    this.#ready(this.#client !== null)
  }
}

/** The items a stream holds, in journal order. */
const itemsOf = (shared: SharedStream): Item[] =>
  [...shared.entries().values()]
    .map((value) => value as unknown as ConversationEntry)
    .toSorted((a, b) => a.seq - b.seq)
    .map((entry) => entry.item)

if (!customElements.get('wica-guest-chat')) customElements.define('wica-guest-chat', WicaGuestChat)
