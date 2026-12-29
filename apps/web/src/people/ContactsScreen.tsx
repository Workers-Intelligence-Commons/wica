// The person's contacts (ADR 0085): who asks to be one, the way to ask someone by their exact
// username, and those they blocked.

import type { ClientFailure } from '@workers-intelligence-commons/wica-client'
import type { PersonView } from '@workers-intelligence-commons/wica-client/api'
import { useAround, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton, TextInput } from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { Link } from '../Link.tsx'
import { navigate } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { Room } from '../rooms/Room.tsx'
import { useBusy } from '../ui/busy.ts'
import { Help, P, submitOnEnter } from '../ui/kit.tsx'
import { classes, WebView } from '../ui/web.ts'
import { ContactSheet } from './ContactSheet.tsx'
import { Face, NameOf, pageOf } from './Face.tsx'
import { firstNameOf, useAlone, usePeople } from './people.ts'
import { Column, Title } from './PersonScreen.tsx'
import { nobodyWords, usernameIn } from './ShareWindow.tsx'

/** A row that leads to the page of a person. */
function PersonRow(props: {
  readonly person: PersonView
  readonly says?: string
  readonly end?: ReactNode
}) {
  const t = useWords()
  const { person } = props
  const page = pageOf(person)
  const inside = (
    <>
      <Face person={person} size={40} />
      <NameOf person={person} {...(props.says === undefined ? {} : { says: props.says })} />
    </>
  )
  return (
    <WebView role="listitem" style={classes('wica-member')}>
      {page === null ? (
        <WebView style={classes('wica-contact')}>{inside}</WebView>
      ) : (
        <Link
          to={page}
          label={t('people:openPage', { who: person.name })}
          classNames="wica-contact wic-focus"
        >
          {inside}
        </Link>
      )}
      {props.end}
    </WebView>
  )
}

export function ContactsScreen() {
  const t = useWords()
  const alone = useAlone()
  const people = usePeople()
  return (
    <Room title={t('people:contacts')} crab={null} icon="users" find={false} views={[]}>
      <Column>
        {alone ? (
          <P>{t('people:contactsAlone')}</P>
        ) : people.known ? (
          <Contacts />
        ) : (
          <Skeleton lines={6} label={t('people:contactsLoading')} />
        )}
      </Column>
    </Room>
  )
}

function Contacts() {
  const t = useWords()
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const people = usePeople()
  const { reload } = useAround()
  const [typed, setTyped] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const username = usernameIn(typed)
  const run = (
    key: string,
    act: () => Promise<{ ok: true } | { ok: false; failure: ClientFailure }>,
    said?: string,
  ) =>
    busy.run(key, async () => {
      const done = await act()
      if (!done.ok) notice({ text: describe(done.failure), warn: true })
      else if (said !== undefined) notice({ text: said })
      await reload()
    })
  const ask = () => {
    if (username === '' || busy.any) return
    if (people.contacts.some((it) => it.username === username))
      return navigate({ page: 'person', username })
    void busy.run('ask', async () => {
      setFailure(null)
      const asked = await client.askContact(username)
      if (!asked.ok) return setFailure(nobodyWords(asked.failure, username))
      notice({ text: t('people:wasAsked', { name: `@${username}` }) })
      setTyped('')
      await reload()
    })
  }
  const [first, ...others] = people.asks
  const blocked = [...people.blocked].map((id) => people.personOf(id))
  return (
    <>
      {first === undefined ? null : (
        <WebView style={classes('wica-focal')}>
          <ContactSheet key={first.id} person={first} />
        </WebView>
      )}
      {others.length === 0 ? null : (
        <>
          <Title>{t('people:contactsAsk')}</Title>
          <WebView role="list">
            {others.map((person) => (
              <PersonRow
                key={person.id}
                person={person}
                end={
                  <Button
                    variant="ink"
                    busy={busy.on(person.id)}
                    onClick={() =>
                      void run(
                        person.id,
                        () => client.acceptContact(person.username ?? ''),
                        t('people:contactAccepted', { name: firstNameOf(person) }),
                      )
                    }
                    label={t('people:accept')}
                  />
                }
              />
            ))}
          </WebView>
        </>
      )}
      <WebView style={classes('wica-ask-contact')}>
        <TextInput
          label={t('people:contactAsk')}
          hint={t('people:contactAskHint')}
          placeholder={t('people:exampleUsername')}
          value={typed}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => {
            setTyped(event.target.value)
            setFailure(null)
          }}
          error={failure ?? undefined}
          {...submitOnEnter(ask)}
        />
        <Button
          variant="ink"
          busy={busy.on('ask')}
          disabled={username === ''}
          onClick={ask}
          label={t('people:ask')}
        />
      </WebView>
      <Title>{t('people:contactsYours')}</Title>
      {people.contacts.length === 0 ? (
        <Help>
          {people.me?.username
            ? t('people:nobodyYetFind', { username: people.me.username })
            : t('people:nobodyYet')}
        </Help>
      ) : (
        <WebView role="list">
          {people.contacts.map((person) => (
            <PersonRow
              key={person.id}
              person={person}
              {...(person.here ? { says: t('people:isHere') } : {})}
            />
          ))}
        </WebView>
      )}
      {people.asked.length === 0 ? null : (
        <>
          <Title>{t('people:requestsSent')}</Title>
          <WebView role="list">
            {people.asked.map((person) => (
              <PersonRow
                key={person.id}
                person={person}
                says={t('people:noAnswer')}
                end={
                  <Button
                    variant="quiet"
                    busy={busy.on(person.id)}
                    onClick={() =>
                      void run(person.id, () => client.withdrawContact(person.username ?? ''))
                    }
                    label={t('people:takeBack')}
                  />
                }
              />
            ))}
          </WebView>
        </>
      )}
      {blocked.length === 0 ? null : (
        <>
          <Title>{t('people:blocked')}</Title>
          <WebView role="list">
            {blocked.map((person) => (
              <PersonRow
                key={person.id}
                person={person}
                end={
                  <Button
                    variant="quiet"
                    busy={busy.on(person.id)}
                    onClick={() => void run(person.id, () => client.unblock(person.username ?? ''))}
                    label={t('people:unblock')}
                  />
                }
              />
            ))}
          </WebView>
        </>
      )}
    </>
  )
}
