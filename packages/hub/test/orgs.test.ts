import { describe, expect, test } from 'bun:test'
import { orgStoreConformance } from '../src/orgs/conformance.ts'
import {
  canManage,
  canSee,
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
const eve = viewer('eve', { beta: 'admin' })

const person = (personId: string): Owner => ({ kind: 'person', personId })
const org = (organizationId: string): Owner => ({ kind: 'organization', organizationId })
const instance: Owner = { kind: 'instance' }
const privately: Visibility = { level: 'private' }
const toOrg = (organizationId: string): Visibility => ({ level: 'organization', organizationId })
const toAll: Visibility = { level: 'instance' }
const at = (owner: Owner, visibility: Visibility): Placement => ({ owner, visibility })

describe('who sees a resource', () => {
  test('a private resource of a person is theirs alone, even for the instance admin', () => {
    const p = at(person('bob'), privately)
    expect([canSee(bob, p), canSee(ada, p), canSee(eve, p)]).toEqual([true, false, false])
  })

  test('a resource shared with an organization reaches its members and its owner', () => {
    const p = at(person('bob'), toOrg('acme'))
    expect([canSee(bob, p), canSee(ada, p), canSee(eve, p)]).toEqual([true, true, false])
    // Its owner keeps it after leaving the organization.
    expect(canSee(viewer('bob'), p)).toBe(true)
  })

  test('an organization’s resource reaches its members only, unless shared with the instance', () => {
    expect(canSee(eve, at(org('acme'), toOrg('acme')))).toBe(false)
    expect(canSee(bob, at(org('acme'), toOrg('acme')))).toBe(true)
    expect(canSee(eve, at(org('acme'), toAll))).toBe(true)
  })

  test('an instance resource reaches everyone', () => {
    expect(canSee(viewer('newcomer'), at(instance, toAll))).toBe(true)
  })
})

describe('who manages a resource', () => {
  test('a person manages their own, an admin their organization’s, an instance admin the instance’s', () => {
    expect([canManage(bob, person('bob')), canManage(ada, person('bob'))]).toEqual([true, false])
    expect([canManage(ada, org('acme')), canManage(bob, org('acme'))]).toEqual([true, false])
    expect([canManage(ada, instance), canManage(eve, instance)]).toEqual([true, false])
  })
})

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

  test('only whoever manages the owner places its resources', () => {
    expect(tag(checkPlacement(bob, at(org('acme'), toAll)))).toEqual({ _tag: 'NotManager' })
    expect(tag(checkPlacement(bob, at(instance, toAll)))).toEqual({ _tag: 'NotManager' })
    expect(tag(checkPlacement(ada, at(person('bob'), toAll)))).toEqual({ _tag: 'NotManager' })
  })
})
