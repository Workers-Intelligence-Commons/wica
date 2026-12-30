// The tree of the settings (ADR 0026): the person's own sections, then one group per
// organization, filtered by their role in it, then this Wica for its administrators.

import type { AccountView, RoleName } from '@workers-intelligence-commons/wica-client'
import { say } from '../language/i18n.ts'
import { dates, wholeDay } from '../language/format.ts'
import type { OrganizationSection, SettingsPlace, WicaSection, YourSection } from '../navigation.ts'

export const YOUR_TITLES: Record<YourSection, string> = {
  get profile() {
    return say('settings:profileTitle')
  },
  get appearance() {
    return say('settings:appearanceTitle')
  },
  get 'sign-in'() {
    return say('settings:signInTitle')
  },
  get wicamarades() {
    return say('settings:wicamaradesTitle')
  },
  get models() {
    return say('settings:modelsTitle')
  },
  get connectors() {
    return say('settings:connectorsTitle')
  },
  get skills() {
    return say('settings:skillsTitle')
  },
  get machines() {
    return say('settings:machinesTitle')
  },
  get notifications() {
    return say('settings:notificationsTitle')
  },
  get permissions() {
    return say('settings:permissionsTitle')
  },
  get programs() {
    return say('settings:programsTitle')
  },
  get known() {
    return say('settings:knownTitle')
  },
  get data() {
    return say('settings:dataTitle')
  },
}

export const ORGANIZATION_TITLES: Record<OrganizationSection, string> = {
  get members() {
    return say('settings:membersTitle')
  },
  get connectors() {
    return say('settings:connectorsTitle')
  },
  get skills() {
    return say('settings:skillsTitle')
  },
  get models() {
    return say('settings:modelsTitle')
  },
  get 'usage-limits'() {
    return say('settings:usageLimitsTitle')
  },
  get permissions() {
    return say('settings:permissionsTitle')
  },
}

/**
 * The sections of this Wica, for its administrators. Those the person also has for themselves say
 * whose they are, so that the column never shows the same title twice under "You" and here.
 */
export const WICA_TITLES: Record<WicaSection, string> = {
  get accounts() {
    return say('settings:accountsTitle')
  },
  get 'sign-in'() {
    return say('settings:howPeopleSignIn')
  },
  get organizations() {
    return say('settings:organizationsTitle')
  },
  get models() {
    return say('settings:everyonesModels')
  },
  get connectors() {
    return say('settings:everyonesConnectors')
  },
  get skills() {
    return say('settings:everyonesSkills')
  },
  get 'usage-limits'() {
    return say('settings:usageLimitsTitle')
  },
  get permissions() {
    return say('settings:everyonesPermissions')
  },
  get email() {
    return say('settings:emailTitle')
  },
  get search() {
    return say('settings:searchTitle')
  },
  get files() {
    return say('settings:filesTitle')
  },
}

/**
 * The sections of a Wica of one person (ADR 0080): what only makes sense for several is not there,
 * and what it shares with their own sections says how it differs.
 */
const ALONE_TITLES: Partial<Record<WicaSection, string>> = {
  get models() {
    return say('settings:subscriptionsTitle')
  },
  get connectors() {
    return say('settings:registeredServices')
  },
  get email() {
    return say('settings:emailTitle')
  },
  get search() {
    return say('settings:searchTitle')
  },
  get 'usage-limits'() {
    return say('settings:limitsTitle')
  },
}

const wicaTitles = (context: SettingsContext) => (context.several ? WICA_TITLES : ALONE_TITLES)

export const ROLE_TITLES: Record<RoleName, string> = {
  get owner() {
    return say('settings:roleOwner')
  },
  get admin() {
    return say('settings:roleAdmin')
  },
  get member() {
    return say('settings:roleMember')
  },
  get viewer() {
    return say('settings:roleViewer')
  },
}

/** The sections of an organization each role sees. */
const ROLE_SECTIONS: Record<RoleName, readonly OrganizationSection[]> = {
  viewer: ['members'],
  member: ['members', 'connectors', 'skills'],
  admin: ['members', 'connectors', 'skills', 'models', 'usage-limits', 'permissions'],
  owner: ['members', 'connectors', 'skills', 'models', 'usage-limits', 'permissions'],
}

/** Whether a role manages the organization: changes its members, Connectors, skills and limits. */
export const manages = (role: RoleName) => role === 'owner' || role === 'admin'

/** Whether a role may make agents and start conversations that work for the organization. */
export const startsWorkFor = (role: RoleName) => role !== 'viewer'

export type SettingsGroup = {
  /** `null` for the person's own group when it is the only one. */
  readonly heading: string | null
  /** The person's role, beside an organization's heading. */
  readonly role: string | null
  readonly sections: readonly { readonly place: SettingsPlace; readonly title: string }[]
}

/** The sections that need no account: what a guest has is Wicamarades, and this browser. */
const GUEST_SECTIONS: ReadonlySet<YourSection> = new Set(['appearance', 'wicamarades'])

/** What decides the tree besides the account. */
export type SettingsContext = {
  readonly account: AccountView
  /** Wica runs for one person without sign-in (ADR 0003). */
  readonly singlePerson: boolean
  /** Someone a bank pays for, who has no account yet (ADR 0089). */
  readonly guest?: boolean
  /** Several people share this Wica, as its settings say to its administrators (ADR 0080). */
  readonly several: boolean
  /**
   * An organization an administrator of this Wica opened without belonging to it, which they
   * manage as its owner would.
   */
  readonly opened?: { readonly id: string; readonly name: string } | undefined
}

/**
 * What the person may do in an organization: their role in it, or an owner's for an administrator
 * of this Wica, who manages every organization as its owner would.
 */
export function roleIn(context: SettingsContext, organizationId: string): RoleName | null {
  if (context.account.administrator) return 'owner'
  return context.account.organizations.find((o) => o.id === organizationId)?.role ?? null
}

/** The groups of the column, in order, each with the sections the person sees. */
export function settingsTree(context: SettingsContext): SettingsGroup[] {
  const { account } = context
  const yours = (Object.keys(YOUR_TITLES) as YourSection[]).filter(
    (section) =>
      (section !== 'sign-in' || !context.singlePerson) &&
      (context.guest !== true || GUEST_SECTIONS.has(section)),
  )
  const organizations = [
    ...account.organizations.map((o) => ({ ...o, label: ROLE_TITLES[o.role] as string | null })),
    ...(context.opened &&
    account.administrator &&
    !account.organizations.some((o) => o.id === context.opened?.id)
      ? [{ ...context.opened, role: 'owner' as const, label: null }]
      : []),
  ]
  const groups: SettingsGroup[] = [
    {
      heading: organizations.length === 0 && !account.administrator ? null : say('settings:you'),
      role: null,
      sections: yours.map((section) => ({
        place: { group: 'you', section },
        title: YOUR_TITLES[section],
      })),
    },
    ...organizations.map((organization): SettingsGroup => ({
      heading: organization.name,
      role: organization.label,
      sections: ROLE_SECTIONS[account.administrator ? 'owner' : organization.role].map(
        (section) => ({
          place: { group: 'organization', organizationId: organization.id, section },
          title: ORGANIZATION_TITLES[section],
        }),
      ),
    })),
  ]
  if (account.administrator)
    groups.push({
      heading: say('settings:thisInstance'),
      role: null,
      sections: Object.entries(wicaTitles(context)).map(([section, title]) => ({
        place: { group: 'wica', section: section as WicaSection },
        title,
      })),
    })
  return groups
}

/** Whether the person sees this section: an address they may not open shows no section. */
export function sees(context: SettingsContext, place: SettingsPlace): boolean {
  return settingsTree(context).some((group) =>
    group.sections.some((s) => JSON.stringify(s.place) === JSON.stringify(place)),
  )
}

/** The title of a section, as its heading and the column show it. */
export function titleOf(context: SettingsContext, place: SettingsPlace): string {
  switch (place.group) {
    case 'you':
      return YOUR_TITLES[place.section]
    case 'organization':
      return ORGANIZATION_TITLES[place.section]
    case 'wica':
      return wicaTitles(context)[place.section] ?? WICA_TITLES[place.section]
  }
}

const wholeMoment = dates({
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

/** The moment something ends by itself, such as "3 December 2026, 18:30", in the person's time. */
export const momentText = (iso: string) => wholeMoment(new Date(iso))

/** A date as the settings show it, such as "3 December 2026". */
export const dateText = (iso: string) => wholeDay(new Date(iso))
