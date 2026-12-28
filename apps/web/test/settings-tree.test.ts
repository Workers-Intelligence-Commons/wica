// The settings follow who acts (ADR 0026): each person sees their own sections, each of their
// organizations by their role in it, and this Wica only when they administer it.

import { expect, test } from 'bun:test'
import type { AccountView, RoleName } from '@workers-intelligence-commons/wica-client'
import { ROLE_ACTIONS } from '../../../packages/core/src/authz/adapters/fixed-roles/authorization.ts'
import type { Action } from '../../../packages/core/src/authz/port.ts'
import {
  manages,
  type SettingsContext,
  sees,
  settingsTree,
  startsWorkFor,
} from '../src/settings/tree.ts'

const account = (roles: readonly RoleName[] = [], administrator = false): AccountView => ({
  id: 'p1',
  name: 'Ada',
  administrator,
  awaitsAdministrator: false,
  signInBefore: null,
  turnedAwaySince: null,
  email: null,
  signedInAt: null,
  setupEndedAt: null,
  theme: null,
  organizations: roles.map((role, i) => ({ id: `o${i}`, name: `Org ${i}`, role })),
})

const context = (given: Partial<SettingsContext> & { account: AccountView }): SettingsContext => ({
  singlePerson: false,
  several: true,
  ...given,
})

/** The column as text: each heading with its role, then its sections' titles. */
const column = (c: SettingsContext) =>
  settingsTree(c).map((group) => [
    group.role === null ? group.heading : `${group.heading} (${group.role})`,
    ...group.sections.map((s) => s.title),
  ])

const YOU = [
  'Profile',
  'Appearance',
  'Sign-in',
  'Wicamarades',
  'Models',
  'Connectors',
  'Skills',
  'Machines',
  'Notifications',
  'Tool approvals',
  'Connected programs',
  'Your data',
]

test('a person in no organization sees their own sections, without a heading', () => {
  expect(column(context({ account: account() }))).toEqual([[null, ...YOU]])
})

test('each role sees its sections of the organization', () => {
  expect(column(context({ account: account(['viewer', 'member', 'admin', 'owner']) }))).toEqual([
    ['You', ...YOU],
    ['Org 0 (Viewer)', 'Members'],
    ['Org 1 (Member)', 'Members', 'Connectors', 'Skills'],
    [
      'Org 2 (Admin)',
      'Members',
      'Connectors',
      'Skills',
      'Models',
      'Usage limits',
      'Tool approvals',
    ],
    [
      'Org 3 (Owner)',
      'Members',
      'Connectors',
      'Skills',
      'Models',
      'Usage limits',
      'Tool approvals',
    ],
  ])
})

test('an administrator sees This Wica, and manages every organization as an owner', () => {
  const admin = context({
    account: account(['viewer'], true),
    opened: { id: 'acme', name: 'Acme' },
  })
  expect(column(admin)).toEqual([
    ['You', ...YOU],
    [
      'Org 0 (Viewer)',
      'Members',
      'Connectors',
      'Skills',
      'Models',
      'Usage limits',
      'Tool approvals',
    ],
    ['Acme', 'Members', 'Connectors', 'Skills', 'Models', 'Usage limits', 'Tool approvals'],
    [
      'This Wica Instance',
      'Accounts',
      'How people sign in',
      'Organizations',
      'Everyone’s models',
      'Everyone’s Connectors',
      'Everyone’s skills',
      'Usage limits',
      'Everyone’s tool approvals',
      'Email',
      'Search by meaning',
      'Files',
    ],
  ])
  expect(sees(admin, { group: 'organization', organizationId: 'acme', section: 'models' })).toBe(
    true,
  )
})

test('the column never shows one title twice in two groups of a person', () => {
  const admin = context({ account: { ...account(), administrator: true } })
  const titles = settingsTree(admin).flatMap((group) => group.sections.map((s) => s.title))
  expect(new Set(titles).size).toBe(titles.length)
})

test('a person sees no section their role does not give', () => {
  const viewer = context({ account: account(['viewer']) })
  expect(sees(viewer, { group: 'organization', organizationId: 'o0', section: 'members' })).toBe(
    true,
  )
  expect(sees(viewer, { group: 'organization', organizationId: 'o0', section: 'skills' })).toBe(
    false,
  )
  expect(sees(viewer, { group: 'organization', organizationId: 'other', section: 'members' })).toBe(
    false,
  )
  expect(sees(viewer, { group: 'wica', section: 'accounts' })).toBe(false)
  // An organization opened by someone who does not administer this Wica gives nothing.
  const opened = context({ account: account(), opened: { id: 'acme', name: 'Acme' } })
  expect(sees(opened, { group: 'organization', organizationId: 'acme', section: 'members' })).toBe(
    false,
  )
})

test('a Wica of one person shows only the settings that make sense for them', () => {
  const alone = context({
    account: { ...account(), administrator: true },
    singlePerson: true,
    several: false,
  })
  expect(column(alone).at(-1)).toEqual([
    'This Wica Instance',
    'Subscriptions',
    'Registered services',
    'Email',
    'Search by meaning',
    'Limits',
  ])
  expect(sees(alone, { group: 'wica', section: 'files' })).toBe(false)
  const titles = settingsTree(alone).flatMap((group) => group.sections.map((s) => s.title))
  expect(new Set(titles).size).toBe(titles.length)
})

test('sign-in hides for one person without sign-in', () => {
  const single = settingsTree(context({ account: account(), singlePerson: true }))[0]
  expect(single?.sections.map((s) => s.title)).not.toContain('Sign-in')
})

/** Whether Wica's authorization lets `role` do every one of `actions` in its organization. */
const may = (role: RoleName, ...actions: Action[]) =>
  actions.every((action) => ROLE_ACTIONS[role].has(action))

test("the sections of each role follow what Wica's authorization lets that role do", () => {
  const ROLES: readonly RoleName[] = ['viewer', 'member', 'admin', 'owner']
  for (const role of ROLES) {
    const expected = [
      'Members',
      ...(may(role, 'connector.use', 'skill.use') ? ['Connectors', 'Skills'] : []),
      ...(may(role, 'model.manage', 'quota.set') ? ['Models', 'Usage limits'] : []),
      ...(may(role, 'organization.administer') ? ['Tool approvals'] : []),
    ]
    expect(column(context({ account: account([role]) }))[1]?.slice(1)).toEqual(expected)
    expect(manages(role)).toBe(may(role, 'organization.administer'))
    expect(startsWorkFor(role)).toBe(may(role, 'agent.create', 'conversation.start'))
  }
})
