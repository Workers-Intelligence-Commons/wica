// The rail (the wica-interface skill, "Global things on the outermost layer"): everything that
// acts on everything, or on the person. Home with the count of what waits, the organizations, the
// search across every room, the month's cost, Settings, and the person's menu. On a phone it is
// the top bar over the hall, which is the list of rooms, where the organizations fold into one
// button.

import { IconButton, IconLink } from '../ui/IconButton.tsx'
import { Popover } from '@workers-intelligence-commons/components'
import { classes, WebText, WebView } from '../ui/web.ts'
import type { Layout } from '../ui/layout.ts'
import { navigate, type Route } from '../navigation.ts'
import { CostMeter, useMonthCost } from '../rooms/Cost.tsx'
import { useRoomStates, waitingCount } from '../rooms/watch.tsx'
import { Pressable } from 'react-native'
import { useEffect, useRef, useState } from 'react'
import { initialsOf } from './organization.tsx'
import { SearchDialog } from './Search.tsx'
import { useAsking } from '../explain/Explain.tsx'
import { explains } from '../explain/explanations.ts'

export type Organization = { readonly id: string | null; readonly name: string }

/** The person alone, as the first organization of the rail. */
export const JUST_ME: Organization = { id: null, name: 'Just me' }

const shortName = (organization: Organization) =>
  organization.id === null ? 'Me' : initialsOf(organization.name)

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
  const waiting = waitingCount(useRoomStates())
  const cost = useMonthCost(props.organizationId)
  const [searching, setSearching] = useState(false)
  const phone = props.layout === 'phone'
  const current = props.organizations.find((o) => o.id === props.organizationId) ?? JUST_ME
  const choose = (id: string | null) => {
    props.onOrganization(id)
    navigate({ page: 'home' })
  }
  const home = props.route.page === 'home'
  const rail = useRef<unknown>(null)
  useTipsOnScreen(rail)
  return (
    <WebView
      ref={rail as never}
      role="navigation"
      aria-label="Everywhere"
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
          label={
            waiting === 0
              ? 'Home'
              : `Home: ${waiting === 1 ? 'one thing waits' : `${waiting} things wait`} for you`
          }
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
            label="Organizations"
            side="below"
            trigger={(open, toggle) => (
              <Pressable
                role="button"
                aria-label={`${current.name}: change the organization`}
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
              <WebView style={classes('wic-menu')}>
                {props.organizations.map((o) => (
                  <Pressable
                    key={o.id ?? ''}
                    role="button"
                    aria-pressed={o.id === props.organizationId}
                    onPress={() => {
                      close()
                      choose(o.id)
                    }}
                    style={classes('wic-menu-item wic-focus')}
                  >
                    <WebText>{o.name}</WebText>
                  </Pressable>
                ))}
              </WebView>
            )}
          </Popover>
        ) : null
      ) : (
        props.organizations.map((o) => (
          <OrganizationButton
            key={o.id ?? ''}
            organization={o}
            current={o.id === props.organizationId}
            onPress={() => choose(o.id)}
          />
        ))
      )}
      <WebView style={classes('wica-rail-grow')} />
      <IconButton
        icon="magnifying-glass"
        tip={phone ? 'down' : 'right'}
        label="Find a room"
        explain="search"
        onPress={() => setSearching(true)}
      />
      {cost === null ? null : (
        <CostMeter cost={cost} look="rail" side={phone ? 'below-end' : 'right'} />
      )}
      <IconLink
        icon="gear"
        size={24}
        tip={phone ? 'down' : 'right'}
        label="Settings"
        explain="settings"
        to={{ page: 'settings', place: { group: 'you', section: 'profile' }, menu: true }}
        current={props.route.page === 'settings'}
      />
      <AskButton phone={phone} />
      <PersonMenu name={props.name} phone={phone} onSignOut={props.onSignOut} />
      <SearchDialog open={searching} onClose={() => setSearching(false)} />
    </WebView>
  )
}

/**
 * The question button: the person asks what a part of the screen is, and the house crab explains
 * the part they click next. It is the rail's, because asking acts on every screen.
 */
function AskButton(props: { readonly phone: boolean }) {
  const asking = useAsking()
  return (
    <IconButton
      icon="question"
      tip={props.phone ? 'down' : 'right'}
      label={asking.on ? 'Stop asking what things are' : 'What is this? Then click any part'}
      pressed={asking.on}
      dataSet={{ explainToggle: '' }}
      onPress={() => asking.toggle(document.querySelector('[data-explain-toggle]'))}
    />
  )
}

/**
 * The rail scrolls when it is taller than the window, so it clips what sticks out of it: the
 * tooltips on its right are placed on the screen instead, from their button's place, which the
 * button gives them in `--tip-x` and `--tip-y` when it is hovered or focused. On a phone the rail
 * is the top bar, and a tooltip under a button would stick out of the screen at its edges: it
 * starts at its button's left edge on the left half of the bar, and ends at its right edge on the
 * right half (`tipBelow`).
 */
function useTipsOnScreen(rail: { readonly current: unknown }) {
  useEffect(() => {
    const element = rail.current as HTMLElement | null
    if (!element) return
    const place = (event: Event) => {
      const button = (event.target as Element | null)?.closest<HTMLElement>(
        '.wic-tip-right, .wic-tip-down',
      )
      if (!button || !element.contains(button)) return
      const box = button.getBoundingClientRect()
      if (button.classList.contains('wic-tip-down')) {
        const below = tipBelow(box, window.innerWidth)
        button.style.setProperty('--tip-left', below.left)
        button.style.setProperty('--tip-right', below.right)
        button.style.setProperty('--tip-room', below.room)
        button.style.setProperty('--tip-y', `${box.bottom + 6}px`)
        return
      }
      button.style.setProperty('--tip-x', `${box.right + 6}px`)
      button.style.setProperty('--tip-y', `${box.top + box.height / 2}px`)
    }
    element.addEventListener('pointerover', place)
    element.addEventListener('focusin', place)
    // A click opens what the button holds and shows its tooltip as well, without either of the
    // two above: a finger on a phone never hovers.
    element.addEventListener('click', place)
    return () => {
      element.removeEventListener('pointerover', place)
      element.removeEventListener('focusin', place)
      element.removeEventListener('click', place)
    }
  }, [rail])
}

/**
 * Where a tooltip under a button of the top bar goes, as CSS `left` and `right`: from the button's
 * left edge on the left half of a screen `width` wide, to its right edge on the right half.
 */
export function tipBelow(
  box: { readonly left: number; readonly right: number },
  width: number,
): { readonly left: string; readonly right: string; readonly room: string } {
  // A tooltip that starts at its button's left edge may only run as far as the screen lets it,
  // and one that ends at its right edge only as far as the button's left side is away.
  const start = Math.max(4, box.left)
  const end = Math.max(4, width - box.right)
  return (box.left + box.right) / 2 < width / 2
    ? { left: `${start}px`, right: 'auto', room: `${Math.max(120, width - start - 8)}px` }
    : { left: 'auto', right: `${end}px`, room: `${Math.max(120, width - end - 8)}px` }
}

/** The person's menu: their profile, the trash, and signing out. */
function PersonMenu(props: {
  readonly name: string
  readonly phone: boolean
  readonly onSignOut: (() => void) | null
}) {
  const initial = [...props.name.trim()][0]?.toLocaleUpperCase() ?? '?'
  return (
    <Popover
      label={props.name}
      side={props.phone ? 'below-end' : 'right'}
      trigger={(open, toggle) => (
        <Pressable
          role="button"
          aria-label={`${props.name}: ${props.onSignOut === null ? 'profile and trash' : 'profile, trash and sign out'}`}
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
            Profile
          </MenuLink>
          <MenuLink to={{ page: 'trash' }} onGo={close}>
            Trash
          </MenuLink>
          {props.onSignOut === null ? null : (
            <Pressable
              role="button"
              onPress={props.onSignOut}
              style={classes('wic-menu-item wic-focus')}
            >
              <WebText>Sign out</WebText>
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
