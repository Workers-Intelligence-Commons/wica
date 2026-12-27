import { describe, expect, test } from 'bun:test'
import { orgStoreConformance } from '../src/orgs/conformance.ts'
import {
  checkPlacement,
  type Owner,
  type Placement,
  type Role,
  type Viewer,
  type Visibility,
} from '../src/orgs/port.ts'
import { databases } from './storage.ts'

orgStoreConformance(databases)

const viewer = (
  personId: string,
  organizations: Record<string, Role> = {},
  instanceAdmin = false,
): Viewer => ({ personId, instanceAdmin, organizations: new Map(Object.entries(organizations)) })

const ada = viewer('ada', { acme: 'admin' }, true)
const bob = viewer('bob', { acme: 'member' })

const person = (personId: string): Owner => ({ kind: 'person', personId })
const org = (organizationId: string): Owner => ({ kind: 'organization', organizationId })
const instance: Owner = { kind: 'instance' }
const privately: Visibility = { level: 'private' }
const toOrg = (organizationId: string): Visibility => ({ level: 'organization', organizationId })
const toAll: Visibility = { level: 'instance' }
const at = (owner: Owner, visibility: Visibility): Placement => ({ owner, visibility })

const tag = (result: ReturnType<typeof checkPlacement>) => (result.ok ? 'ok' : result.failure)

describe('where a resource may be placed', () => {
  test('a person shares with themselves, their organizations or the instance', () => {
    expect(tag(checkPlacement(bob, at(person('bob'), privately)))).toBe('ok')
    expect(tag(checkPlacement(bob, at(person('bob'), toOrg('acme'))))).toBe('ok')
    expect(tag(checkPlacement(bob, at(person('bob'), toAll)))).toBe('ok')
    expect(tag(checkPlacement(bob, at(person('bob'), toOrg('beta'))))).toEqual({
      _tag: 'NotAMember',
      organizationId: 'beta',
    })
  })

  test('an organization’s resource stays within it or goes to the instance', () => {
    expect(tag(checkPlacement(ada, at(org('acme'), toOrg('acme'))))).toBe('ok')
    expect(tag(checkPlacement(ada, at(org('acme'), toAll)))).toBe('ok')
    expect(tag(checkPlacement(ada, at(org('acme'), privately)))).toEqual({
      _tag: 'VisibilityBelowOwner',
    })
    expect(tag(checkPlacement(ada, at(org('acme'), toOrg('beta'))))).toEqual({
      _tag: 'ForeignOrganization',
      organizationId: 'beta',
    })
  })

  test('the instance’s resource is visible to the whole instance', () => {
    expect(tag(checkPlacement(ada, at(instance, toAll)))).toBe('ok')
    expect(tag(checkPlacement(ada, at(instance, toOrg('acme'))))).toEqual({
      _tag: 'VisibilityBelowOwner',
    })
  })
})
