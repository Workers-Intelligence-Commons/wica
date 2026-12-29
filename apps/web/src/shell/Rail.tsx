// The rail (the wica-interface skill, "Global things on the outermost layer"): everything that
// acts on everything, or on the person. Home with the count of what waits, the organizations, the
// search across every room, the month's cost, Settings, and the person's menu. On a phone it is
// the top bar over the hall, which is the list of rooms, where the organizations fold into one
// button.

import { IconButton, IconLink } from '../ui/IconButton.tsx'
import { Popover } from '@workers-intelligence-commons/components'
import { MenuRow, MenuRows } from '../ui/Menu.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import type { Layout } from '../ui/layout.ts'
import { say, useWords } from '../language/i18n.ts'
import { navigate, type Route } from '../navigation.ts'
import { useAlone, useIsGuest } from '../people/people.ts'
import { CostMeter, useMonthCost } from '../rooms/Cost.tsx'
import { useWaitingCount } from '../rooms/watch.tsx'
import { Pressable } from 'react-native'
import { useEffect, useRef, useState } from 'react'
import { initialsOf } from './organization.tsx'
import { SearchDialog } from './Search.tsx'
import { useAsking } from '../explain/Explain.tsx'
import { explains } from '../explain/explanations.ts'

export type Organization = { readonly id: string | null; readonly name: string }

/** The person alone, as the first organization of the rail. */
export const JUST_ME: Organization = {
  id: null,
  get name() {
    return say('shell:justMe')
  },
}

const shortName = (organization: Organization) =>
  organization.id === null ? say('shell:me') : initialsOf(organization.name)

function OrganizationButton(props: {
  readonly organization: Organization
  readonly current: boolean
  readonly onPress: () => void
}) {
  const { organization } = props
  return (
    <Pressable
      role="button"
      aria-label={organization.name}
      aria-pressed={props.current}
      {...explains('organizations')}
      onPress={props.onPress}
      style={classes(
        `wica-org wic-focus wic-tipped wic-tip-right${props.current ? ' wica-org-current' : ''}`,
      )}
    >
      <WebText aria-hidden>{shortName(organization)}</WebText>
      <WebText style={classes('wic-tip')} aria-hidden>
        {organization.name}
      </WebText>
    </Pressable>
  )
}

export function Rail(props: {
  readonly route: Route
  readonly layout: Layout
  readonly name: string
  readonly organizations: readonly Organization[]
  readonly organizationId: string | null
  readonly onOrganization: (id: string | null) => void
  /** `null` where no one signs out, on a Wica that runs for one person. */
  readonly onSignOut: (() => void) | null
}) {
  const t = useWords()
  const waiting = useWaitingCount()
  const cost = useMonthCost(props.organizationId)
  const [searching, setSearching] = useState(false)
  const phone = props.layout === 'phone'
  const alone = useAlone()
  // Contacts, a profile and the trash come with an account.
  const guest = useIsGuest()
  const current = props.organizations.find((o) => o.id === props.organizationId) ?? JUST_ME
  const choose = (id: string | null) => {
    props.onOrganization(id)
    navigate({ page: 'home' })
  }
  const home = props.route.page === 'home'
  // The organization the person is in is in sight in the column, even far down it.
  const column = useRef<unknown>(null)
  useEffect(() => {
    const box = column.current as HTMLElement | null
    box?.querySelector('.wica-org-current')?.scrollIntoView({ block: 'nearest' })
  }, [props.organizationId, props.organizations.length, phone])
  return (
    <WebView
      role="navigation"
      aria-label={t('shell:everywhere')}
      {...explains('rail')}
      style={classes('wica-rail')}
    >
      <WebView style={classes('wica-rail-home')}>
        <IconLink
          icon="house"
          size={24}
          tip={phone ? 'down' : 'right'}
          to={{ page: 'home' }}
          current={home}
          explain="home"
          label={waiting === 0 ? t('shell:home') : t('shell:homeWaiting', { count: waiting })}
        />
        {waiting > 0 ? (
          <WebText style={classes('wica-count')} aria-hidden>
            {waiting}
          </WebText>
        ) : null}
      </WebView>
      {/* On a phone with one organization, no button follows Home for a line to set apart. */}
      {phone && props.organizations.length <= 1 ? null : (
        <WebView style={classes('wica-rail-sep')} />
      )}
      {phone ? (
        props.organizations.length > 1 ? (
          <Popover
            label={t('shell:organizations')}
            side="below"
            trigger={(open, toggle) => (
              <Pressable
                role="button"
                aria-label={t('shell:changeOrganization', { name: current.name })}
                aria-expanded={open}
                {...explains('organizations')}
                onPress={toggle}
                style={classes('wica-org wica-org-current wic-focus')}
              >
                <WebText aria-hidden>{shortName(current)}</WebText>
              </Pressable>
            )}
          >
            {(close) => (
              <OrganizationNames
                organizations={props.organizations}
                organizationId={props.organizationId}
                onChoose={(id) => {
                  close()
                  choose(id)
                }}
              />
            )}
          </Popover>
        ) : null
      ) : (
        <>
          <WebView ref={column} style={classes('wica-rail-orgs')}>
            {props.organizations.map((o) => (
              <OrganizationButton
                key={o.id ?? ''}
                organization={o}
                current={o.id === props.organizationId}
                onPress={() => choose(o.id)}
              />
            ))}
          </WebView>
          {/* Two letters no longer tell many organizations apart: their names are one click away. */}
          {props.organizations.length <= TOLD_BY_LETTERS ? null : (
            <Popover
              label={t('shell:organizations')}
              side="right"
              trigger={(open, toggle) => (
                <IconButton
                  icon="dots-three"
                  tip="right"
                  label={t('shell:organizationsByName')}
                  explain="organizations"
                  expanded={open}
                  onPress={toggle}
                />
              )}
            >
              {(close) => (
                <OrganizationNames
                  organizations={props.organizations}
                  organizationId={props.organizationId}
                  onChoose={(id) => {
                    close()
                    choose(id)
                  }}
                />
              )}
            </Popover>
          )}
        </>
      )}
      <WebView style={classes('wica-rail-grow')} />
      {phone || alone || guest ? null : (
        <IconLink
          icon="users"
          size={24}
          tip="right"
          label={t('common:contacts')}
          explain="contacts"
          to={{ page: 'contacts' }}
          current={props.route.page === 'contacts'}
        />
      )}
      <IconButton
        icon="magnifying-glass"
        tip={phone ? 'down' : 'right'}
        label={t('shell:find')}
        explain="search"
        onPress={() => setSearching(true)}
      />
      {cost === null ? null : (
        <CostMeter cost={cost} look="rail" current={props.route.page === 'spending'} />
      )}
      <IconLink
        icon="gear"
        size={24}
        tip={phone ? 'down' : 'right'}
        label={t('common:settings')}
        explain="settings"
        to={{
          page: 'settings',
          place: { group: 'you', section: guest ? 'wicamarades' : 'profile' },
          menu: true,
        }}
        current={props.route.page === 'settings'}
      />
      <AskButton phone={phone} />
      {guest ? null : (
        <PersonMenu
          name={props.name}
          phone={phone}
          contacts={phone && !alone}
          onSignOut={props.onSignOut}
        />
      )}
      <SearchDialog open={searching} onClose={() => setSearching(false)} />
    </WebView>
  )
}

/** How many organizations the rail tells apart by their letters alone, the person's own included. */
const TOLD_BY_LETTERS = 7

/** The organizations by their names, in a menu. */
function OrganizationNames(props: {
  readonly organizations: readonly Organization[]
  readonly organizationId: string | null
  readonly onChoose: (id: string | null) => void
}) {
  return (
    <MenuRows>
      {props.organizations.map((o) => (
        <MenuRow
          key={o.id ?? ''}
          label={o.name}
          current={o.id === props.organizationId}
          onPress={() => props.onChoose(o.id)}
        />
      ))}
    </MenuRows>
  )
}

/**
 * The question button: the person asks what a part of the screen is, and the house crab explains
 * the part they click next. It is the rail's, because asking acts on every screen.
 */
function AskButton(props: { readonly phone: boolean }) {
  const t = useWords()
  const asking = useAsking()
  return (
    <IconButton
      icon="question"
      tip={props.phone ? 'down' : 'right'}
      label={asking.on ? t('shell:stopAsking') : t('shell:ask')}
      pressed={asking.on}
      dataSet={{ explainToggle: '' }}
      onPress={() => asking.toggle(document.querySelector('[data-explain-toggle]'))}
    />
  )
}

/** The person's menu: their profile, the trash, and signing out. */
function PersonMenu(props: {
  readonly name: string
  readonly phone: boolean
  /** The contacts are found here, where the rail has no place for them. */
  readonly contacts: boolean
  readonly onSignOut: (() => void) | null
}) {
  const t = useWords()
  const initial = [...props.name.trim()][0]?.toLocaleUpperCase() ?? '?'
  return (
    <Popover
      label={props.name}
      side={props.phone ? 'below-end' : 'right'}
      trigger={(open, toggle) => (
        <Pressable
          role="button"
          aria-label={t(props.onSignOut === null ? 'shell:menuAlone' : 'shell:menu', {
            name: props.name,
          })}
          aria-expanded={open}
          {...explains('person')}
          onPress={toggle}
          style={classes(`wica-me wic-focus wic-tipped wic-tip-${props.phone ? 'down' : 'right'}`)}
        >
          <WebText aria-hidden>{initial}</WebText>
          <WebText style={classes('wic-tip')} aria-hidden>
            {props.name}
          </WebText>
        </Pressable>
      )}
    >
      {(close) => (
        <WebView style={classes('wic-menu')}>
          <WebText style={classes('wica-menu-head')}>{props.name}</WebText>
          <MenuLink
            to={{ page: 'settings', place: { group: 'you', section: 'profile' } }}
            onGo={close}
          >
            {t('shell:profile')}
          </MenuLink>
          {props.contacts ? (
            <MenuLink to={{ page: 'contacts' }} onGo={close}>
              {t('common:contacts')}
            </MenuLink>
          ) : null}
          <MenuLink to={{ page: 'trash' }} onGo={close}>
            {t('common:trash')}
          </MenuLink>
          {props.onSignOut === null ? null : (
            <Pressable
              role="button"
              onPress={props.onSignOut}
              style={classes('wic-menu-item wic-focus')}
            >
              <WebText>{t('shell:signOut')}</WebText>
            </Pressable>
          )}
        </WebView>
      )}
    </Popover>
  )
}

function MenuLink(props: {
  readonly to: Route
  readonly onGo: () => void
  readonly children: string
}) {
  return (
    <Pressable
      role="link"
      onPress={() => {
        props.onGo()
        navigate(props.to)
      }}
      style={classes('wic-menu-item wic-focus')}
    >
      <WebText>{props.children}</WebText>
    </Pressable>
  )
}
