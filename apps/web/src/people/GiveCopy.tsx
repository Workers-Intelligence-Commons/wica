// The window that gives a copy of a Wicamarade by a link (ADR 0109), which is not sharing it: whoever
// opens the link makes a Wicamarade of their own. The person reads the exact text that leaves, and
// changes it there without changing their own.

import type { ClientResult } from '@workers-intelligence-commons/wica-client'
import type { AgentView, CopyLinkView } from '@workers-intelligence-commons/wica-client/api'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import {
  Button,
  Checkbox,
  Dialog,
  Skeleton,
  TextArea,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { dayWords } from '../conversation/shore-words.ts'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { pathOf } from '../navigation.ts'
import { useBusy } from '../ui/busy.ts'
import { Failure, Help, P, Row, Unread } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { useAlone } from './people.ts'
import { Part } from './ShareWindow.tsx'

/** The address of a link that gives a copy, which whoever has it opens. */
const addressOf = ({ token }: CopyLinkView) =>
  `${typeof location === 'undefined' ? '' : location.origin}${pathOf({ page: 'copy' })}#${token}`

/** What a copy would start from, as the Wicamarade is now. */
type Draft = {
  readonly instructions: string
  readonly services: readonly string[]
  readonly links: readonly CopyLinkView[]
}

export function GiveCopy(props: {
  readonly agent: { readonly id: string; readonly name: string }
  readonly open: boolean
  readonly onClose: () => void
}) {
  const t = useWords()
  const alone = useAlone()
  return (
    <Dialog
      title={t('people:copyNamed', { name: props.agent.name })}
      open={props.open}
      onClose={props.onClose}
    >
      {!props.open ? null : alone ? <P>{t('people:copyAlone')}</P> : <Giving agent={props.agent} />}
    </Dialog>
  )
}

function Giving(props: { readonly agent: { readonly id: string; readonly name: string } }) {
  const t = useWords()
  const { agent } = props
  const [making, setMaking] = useState(false)
  const draft = useResource(async (client): ClientResult<Draft> => {
    const [view, note, connectors, links] = await Promise.all([
      client.agent(agent.id),
      client.note(`agent/${agent.id}/general.md`),
      client.connectors(),
      client.copyLinks(),
    ])
    if (!view.ok) return view
    // One that wrote nothing of itself yet has no such note.
    const missing =
      !note.ok && (note.failure._tag === 'UnknownNote' || note.failure._tag === 'NotFound')
    if (!note.ok && !missing) return note
    if (!connectors.ok) return connectors
    if (!links.ok) return links
    return {
      ok: true,
      value: {
        instructions: instructionsOf(view.value, note.ok ? note.value.text : ''),
        services: [
          ...new Set(
            connectors.value.connectors
              .filter(({ id }) => view.value.connectors.includes(id))
              .map(({ name }) => name),
          ),
        ],
        links: links.value.links.filter((link) => link.agent === agent.id),
      },
    }
  }, agent.id)
  if (draft.state === 'loading') return <Skeleton lines={6} label={t('people:copyLoading')} />
  if (draft.state === 'failed')
    return <Unread onRetry={draft.reload}>{describe(draft.failure)}</Unread>
  const { links } = draft.value
  return (
    <WebView style={classes('wica-share')}>
      <P>{t('people:copyExplained')}</P>
      {links.map((link) => (
        <CopyLink key={link.id} link={link} onCut={draft.reload} />
      ))}
      {links.length > 0 && !making ? (
        <Row>
          <Button variant="quiet" onClick={() => setMaking(true)} label={t('people:anotherLink')} />
        </Row>
      ) : (
        <NewCopyLink
          agent={agent}
          draft={draft.value}
          onMade={async () => {
            await draft.reload()
            setMaking(false)
          }}
        />
      )}
    </WebView>
  )
}

/** What it follows: its own text, after the one its person wrote before Wicamarades wrote theirs. */
const instructionsOf = ({ instructions }: AgentView, own: string) =>
  [instructions, own]
    .map((it) => it.trim())
    .filter((it) => it !== '')
    .join('\n\n')

function NewCopyLink(props: {
  readonly agent: { readonly id: string; readonly name: string }
  readonly draft: Draft
  readonly onMade: () => Promise<void>
}) {
  const t = useWords()
  const client = useWicaClient()
  const busy = useBusy()
  const { agent, draft } = props
  const [name, setName] = useState(agent.name)
  const [about, setAbout] = useState('')
  const [instructions, setInstructions] = useState(draft.instructions)
  const [without, setWithout] = useState<ReadonlySet<string>>(new Set())
  const [failure, setFailure] = useState<string | null>(null)
  const make = () =>
    busy.run('make', async () => {
      if (name.trim() === '') return
      setFailure(null)
      const made = await client.makeCopyLink(agent.id, {
        name,
        about,
        instructions,
        needs: draft.services.filter((it) => !without.has(it)),
      })
      if (!made.ok) return setFailure(describe(made.failure))
      await props.onMade()
    })
  return (
    <>
      <TextInput
        label={t('people:copyName')}
        value={name}
        maxLength={200}
        onChange={(event) => setName(event.target.value)}
      />
      <TextInput
        label={t('people:copyAbout')}
        hint={t('people:copyAboutHint')}
        value={about}
        maxLength={300}
        onChange={(event) => setAbout(event.target.value)}
      />
      <TextArea
        label={t('people:copyText')}
        hint={t('people:copyTextHint')}
        rows={10}
        value={instructions}
        onChange={(event) => setInstructions(event.target.value)}
      />
      {draft.services.length === 0 ? null : (
        <Part title={t('people:copyNeeds')}>
          <WebView role="group" aria-label={t('people:copyNeeds')}>
            {draft.services.map((service) => (
              <Checkbox
                key={service}
                label={service}
                checked={!without.has(service)}
                onChange={(event) => {
                  const next = new Set(without)
                  if (event.target.checked) next.delete(service)
                  else next.add(service)
                  setWithout(next)
                }}
              />
            ))}
          </WebView>
          <Help>{t('people:copyNeedsHint')}</Help>
        </Part>
      )}
      <Help>{t('people:copySkills')}</Help>
      <Help>{t('people:copyLook')}</Help>
      <Failure>{failure}</Failure>
      <WebView style={classes('wica-share-act')}>
        <WebText role="status" style={classes('wica-says')}>
          {t('people:copyLeaves')}
        </WebText>
        <WebView style={classes('wica-share-button')}>
          <Button
            variant="primary"
            busy={busy.on('make')}
            disabled={name.trim() === ''}
            onClick={() => void make()}
            label={t('people:makeCopyLink')}
          />
        </WebView>
      </WebView>
    </>
  )
}

/** An open link that gives a copy: its address, what leaves by it, and the button that cuts it. */
export function CopyLink(props: {
  readonly link: CopyLinkView
  readonly onCut: () => Promise<void>
}) {
  const t = useWords()
  const { link } = props
  const client = useWicaClient()
  const busy = useBusy()
  const [copied, setCopied] = useState(false)
  const [reading, setReading] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const address = addressOf(link)
  return (
    <Part title={t('people:copyLinkOf', { name: link.name })}>
      <WebText style={classes('wica-address')} selectable>
        {address}
      </WebText>
      <Help>{t('people:copyLinkSince', { date: dayWords(new Date(link.since)) })}</Help>
      {reading ? (
        <WebText style={classes('wica-gifted')} selectable>
          {link.instructions === '' ? t('people:offerNoText') : link.instructions}
        </WebText>
      ) : null}
      <Failure>{failure}</Failure>
      <Row>
        <Button
          variant="ink"
          onClick={() =>
            void navigator.clipboard?.writeText(address).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
          label={copied ? t('people:copied') : t('people:copyLink')}
        />
        <Button
          variant="quiet"
          aria-expanded={reading}
          onClick={() => setReading(!reading)}
          label={reading ? t('people:hideCopyText') : t('people:seeCopyText')}
        />
        <Button
          variant="quiet"
          busy={busy.on('cut')}
          onClick={() =>
            void busy.run('cut', async () => {
              setFailure(null)
              const cut = await client.cutCopyLink(link.id)
              // One that is gone already is what the person wanted.
              if (!cut.ok && cut.failure._tag !== 'NotFound')
                return setFailure(describe(cut.failure))
              await props.onCut()
            })
          }
          label={t('people:cutCopyLink')}
        />
      </Row>
    </Part>
  )
}

/** Every link of the person that gives a copy, of whichever Wicamarade; nothing while there is none. */
export function CopyLinks() {
  const t = useWords()
  const links = useResource((client) => client.copyLinks())
  if (links.state === 'loading') return null
  if (links.state === 'failed')
    return <Unread onRetry={links.reload}>{describe(links.failure)}</Unread>
  if (links.value.links.length === 0) return null
  return (
    <WebView style={classes('wica-share')}>
      <P>{t('people:copyLinksExplained')}</P>
      {links.value.links.map((link) => (
        <CopyLink key={link.id} link={link} onCut={links.reload} />
      ))}
    </WebView>
  )
}
