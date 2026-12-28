import { describe, expect, test } from 'bun:test'
import type { ScimSetting } from '../../src/auth/port.ts'
import { hashToken } from '../../src/auth/tokens.ts'
import { enterBySso, fakeSso, throughSso } from './fake-sso.ts'
import { browserOf, WICA, testWica } from './harness.ts'

const scim = (method: string, path: string, body?: unknown, token = 'directory-token') =>
  new Request(`${WICA}/scim/v2${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/scim+json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

/** A server behind an SSO, whose directory creates and removes its people. */
async function behindSso(
  groups: ScimSetting['groups'] = {},
  options: { claim?: string; signUp?: 'open' } = {},
) {
  const sso = await fakeSso(() => new Date())
  const setting: ScimSetting = {
    tokenHash: await hashToken('directory-token'),
    groups,
    ...(options.claim === undefined ? {} : { claim: options.claim }),
  }
  const way = throughSso(sso, WICA, undefined, () => setting)
  const t = await testWica(way, () => new Date(), {
    signUp: options.signUp ?? 'invitation',
    scim: setting,
  })
  await t.stores.people.create({ id: 'boss', name: 'Boss', at: new Date() })
  await t.orgs.setInstanceAdmin('boss', true)
  /** Who a new browser is once it came in through the SSO. */
  const enter = async (who: string, start?: string) => {
    const browser = browserOf({ 'wica.test': t.fetch, 'sso.test': sso })
    const last = await enterBySso(browser, WICA, who, start)
    return { browser, id: await t.wica.personOf(browser), to: last.headers.get('location') }
  }
  return { ...t, sso, enter }
}

describe('SCIM provisioning', () => {
  test('refuses a directory without the token', async () => {
    const { fetch } = await behindSso()
    expect((await fetch(scim('GET', '/Users', undefined, 'wrong'))).status).toBe(401)
  })

  test('creates a person whom their first sign-in finds, without an invitation', async () => {
    const { fetch, enter } = await behindSso()
    const ada = {
      schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
      userName: 'alovelace',
      name: { givenName: 'Ada', familyName: 'Lovelace' },
      emails: [{ value: 'Ada@Example.org', primary: true }],
    }
    const created = await fetch(scim('POST', '/Users', ada))
    expect(created.status).toBe(201)
    const user = (await created.json()) as { id: string; displayName: string; active: boolean }
    expect(user).toMatchObject({ displayName: 'Ada Lovelace', active: true })
    expect((await enter('ada')).id).toBe(user.id)
    expect((await enter('bob')).to).toContain('error=NotInDirectory')
    expect((await fetch(scim('POST', '/Users', ada))).status).toBe(409)
    const found = (await (
      await fetch(scim('GET', `/Users?filter=${encodeURIComponent('userName eq "alovelace"')}`))
    ).json()) as { totalResults: number; Resources: { id: string }[] }
    expect(found.totalResults).toBe(1)
    expect(found.Resources[0]?.id).toBe(user.id)
  })

  test('finds by the id of the directory whom the SSO names by it, without any address', async () => {
    const { fetch, enter } = await behindSso()
    const user = (await (
      await fetch(scim('POST', '/Users', { userName: 'bob', externalId: 'sub-bob' }))
    ).json()) as { id: string }
    expect((await enter('bob')).id).toBe(user.id)
  })

  test('deactivating or deleting a user ends their session and their sign-in', async () => {
    const { fetch, enter, wica } = await behindSso()
    const user = (await (
      await fetch(scim('POST', '/Users', { userName: 'bob', externalId: 'sub-bob' }))
    ).json()) as { id: string }
    const { browser, id } = await enter('bob')
    expect(id).toBe(user.id)
    const patched = await fetch(
      scim('PATCH', `/Users/${user.id}`, {
        schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
        Operations: [{ op: 'Replace', value: { active: false } }],
      }),
    )
    expect(((await patched.json()) as { active: boolean }).active).toBe(false)
    expect(await wica.personOf(browser)).toBeNull()
    // The SSO still signs them in, but the directory alone gives back what it took away.
    expect((await enter('bob')).to).toContain('error=PersonDeactivated')
    await fetch(
      scim('PUT', `/Users/${user.id}`, { userName: 'bob', displayName: 'Bob', active: true }),
    )
    const back = await enter('bob')
    expect(back.id).toBe(user.id)
    expect((await fetch(scim('DELETE', `/Users/${user.id}`))).status).toBe(204)
    expect(await wica.personOf(back.browser)).toBeNull()
    expect((await fetch(scim('GET', '/Users/nobody'))).status).toBe(404)
  })
})

describe('an SSO that names someone otherwise than its directory', () => {
  // As the providers do that give each application its own `sub`, and never say that an address is
  // confirmed.
  const cy = {
    sub: 'only-for-wica',
    oid: 'object-cy',
    name: 'Cy',
    email: 'cy@example.org',
    preferred_username: 'cy@corp.example.org',
  }
  const provisioned = async (t: Awaited<ReturnType<typeof behindSso>>, email = cy.email) => {
    t.sso.people.cy = cy
    const user = {
      userName: 'cy@corp.example.org',
      externalId: 'object-cy',
      emails: [{ value: email, primary: true }],
    }
    return ((await (await t.fetch(scim('POST', '/Users', user))).json()) as { id: string }).id
  }

  for (const inUserinfo of [false, true])
    test(`the claim an administrator set finds them, ${inUserinfo ? 'said apart' : 'in the ID token'}`, async () => {
      const t = await behindSso({}, { claim: 'oid' })
      t.sso.does.inUserinfo = inUserinfo
      const id = await provisioned(t)
      expect((await t.enter('cy')).id).toBe(id)
      // Known from then on, and cut by the directory.
      const { browser } = await t.enter('cy')
      expect((await t.fetch(scim('DELETE', `/Users/${id}`))).status).toBe(204)
      expect(await t.wica.personOf(browser)).toBeNull()
    })

  for (const [where, email] of [
    ['its address', cy.email],
    ['its name in the directory', 'other@example.org'],
  ] as const)
    test(`without it they get no second account, which the directory would not cut: found by ${where}`, async () => {
      const t = await behindSso({}, { signUp: 'open' })
      const id = await provisioned(t, email)
      const before = await t.stores.people.list()
      expect((await t.enter('cy')).to).toContain('error=NotInDirectory')
      expect(await t.stores.people.list()).toEqual(before)
      const owner = await t.stores.people.owner({ provider: 'https://sso.test', subject: cy.sub })
      // An address nobody confirmed opened nothing.
      expect(owner).toEqual({ ok: true, value: null })
      expect(id).toBeTruthy()
      // Someone else of an open Wica still makes an account.
      t.sso.people.dee = { sub: 'sub-dee', name: 'Dee', email: 'dee@example.org' }
      expect((await t.enter('dee', `${WICA}/auth/sso/start?new=1`)).id).toBeTruthy()
    })

  test('a claim that two people share lets the second one into nothing', async () => {
    const t = await behindSso({}, { claim: 'oid', signUp: 'open' })
    const id = await provisioned(t)
    expect((await t.enter('cy')).id).toBe(id)
    t.sso.people.eve = { sub: 'sub-eve', oid: 'object-cy', name: 'Eve' }
    expect((await t.enter('eve')).to).toContain('error=NotInDirectory')
  })
})

const PATCH_OP = 'urn:ietf:params:scim:api:messages:2.0:PatchOp'

/** A directory whose groups give roles in `acme`, and two provisioned users. */
async function withGroups() {
  const wica = await behindSso({
    Engineering: { organization: 'acme', role: 'member' },
    Leads: { organization: 'acme', role: 'admin' },
    Owners: { organization: 'acme', role: 'owner' },
  })
  const user = async (userName: string) =>
    ((await (await wica.fetch(scim('POST', '/Users', { userName }))).json()) as { id: string }).id
  const roles = async () => {
    const members = await wica.orgs.members('acme')
    return members.ok ? members.value : members.failure._tag
  }
  return { ...wica, ada: await user('ada'), bob: await user('bob'), roles }
}
const byPerson = <T extends { personId: string }>(list: readonly T[]) =>
  list.toSorted((a, b) => (a.personId < b.personId ? -1 : 1))

const members = async <T>(roles: () => Promise<readonly T[] | string>): Promise<readonly T[]> => {
  const found = await roles()
  if (typeof found === 'string') throw new Error(found)
  return found
}

describe('SCIM groups', () => {
  test("gives a group's members the role the setting maps it to, the widest when several", async () => {
    const { fetch, ada, bob, roles } = await withGroups()
    const engineering = await fetch(
      scim('POST', '/Groups', { displayName: 'Engineering', members: [{ value: ada }] }),
    )
    expect(engineering.status).toBe(201)
    const group = (await engineering.json()) as { id: string; members: { value: string }[] }
    expect(group.members).toEqual([{ value: ada }])
    // The organization did not exist: the first group that names it creates it.
    expect(await roles()).toEqual([{ personId: ada, role: 'member' }])
    const leads = (await (
      await fetch(scim('POST', '/Groups', { displayName: 'Leads', members: [{ value: ada }] }))
    ).json()) as { id: string }
    expect(await roles()).toEqual([{ personId: ada, role: 'admin' }])

    await fetch(
      scim('PATCH', `/Groups/${group.id}`, {
        schemas: [PATCH_OP],
        Operations: [{ op: 'add', path: 'members', value: [{ value: bob }] }],
      }),
    )
    await fetch(
      scim('PATCH', `/Groups/${leads.id}`, {
        schemas: [PATCH_OP],
        Operations: [{ op: 'remove', path: `members[value eq "${ada}"]` }],
      }),
    )
    expect(await roles()).toEqual(
      byPerson([
        { personId: ada, role: 'member' },
        { personId: bob, role: 'member' },
      ]),
    )
    expect((await fetch(scim('DELETE', `/Groups/${group.id}`))).status).toBe(204)
    expect(await roles()).toEqual([])
  })

  test('keeps groups that give no role, and finds a group by its display name', async () => {
    const { fetch, ada, roles } = await withGroups()
    await fetch(scim('POST', '/Groups', { displayName: 'Lunch club', members: [{ value: ada }] }))
    // A group the setting does not name still creates the organizations the setting names.
    expect(await roles()).toEqual([])
    const filter = encodeURIComponent('displayName eq "Lunch club"')
    const found = (await (await fetch(scim('GET', `/Groups?filter=${filter}`))).json()) as {
      totalResults: number
      Resources: { displayName: string }[]
    }
    expect(found.totalResults).toBe(1)
    expect(found.Resources[0]?.displayName).toBe('Lunch club')
    expect((await fetch(scim('GET', '/Groups/nothing'))).status).toBe(404)
  })

  test('replacing a group sets its members and its name, and so its role', async () => {
    const { fetch, ada, bob, roles } = await withGroups()
    const group = (await (
      await fetch(
        scim('POST', '/Groups', { displayName: 'Engineering', members: [{ value: ada }] }),
      )
    ).json()) as { id: string }
    const replaced = await fetch(
      scim('PUT', `/Groups/${group.id}`, { displayName: 'Leads', members: [{ value: bob }] }),
    )
    expect(await replaced.json()).toMatchObject({
      displayName: 'Leads',
      members: [{ value: bob }],
    })
    expect(await roles()).toEqual([{ personId: bob, role: 'admin' }])
  })

  test('a role the directory confirms leaves a temporary one until it ends', async () => {
    const { fetch, orgs, ada, bob, roles } = await withGroups()
    const create = (displayName: string, people: string[]) =>
      fetch(scim('POST', '/Groups', { displayName, members: people.map((value) => ({ value })) }))
    await create('Engineering', [ada])
    await create('Owners', [bob])
    const until = new Date(Date.now() + 3_600_000)
    const given = { organizationId: 'acme', personId: ada, role: 'admin' as const, until }
    expect((await orgs.setTemporaryRole(given)).ok).toBe(true)
    const raised = byPerson([
      { personId: ada, role: 'admin' as const, until },
      { personId: bob, role: 'owner' as const },
    ])
    expect(byPerson(await members(roles))).toEqual(raised)
    // Another group of hers changes, and gives no other role.
    await create('Lunch club', [ada])
    expect(byPerson(await members(roles))).toEqual(raised)
  })

  test("removing the last owner's group leaves them the owner until another comes", async () => {
    const { fetch, ada, bob, roles } = await withGroups()
    const owners = (await (
      await fetch(scim('POST', '/Groups', { displayName: 'Owners', members: [{ value: ada }] }))
    ).json()) as { id: string }
    expect(await roles()).toEqual([{ personId: ada, role: 'owner' }])
    const removed = await fetch(
      scim('PATCH', `/Groups/${owners.id}`, {
        schemas: [PATCH_OP],
        Operations: [{ op: 'remove', path: `members[value eq "${ada}"]` }],
      }),
    )
    expect(removed.status).toBe(200)
    expect(await roles()).toEqual([{ personId: ada, role: 'owner' }])
    // Once Bob owns it, the next change of Ada's groups settles her as the directory says.
    await fetch(
      scim('PATCH', `/Groups/${owners.id}`, {
        schemas: [PATCH_OP],
        Operations: [{ op: 'add', path: 'members', value: [{ value: bob }] }],
      }),
    )
    await fetch(scim('POST', '/Groups', { displayName: 'Engineering', members: [{ value: ada }] }))
    expect(await roles()).toEqual(
      byPerson([
        { personId: ada, role: 'member' },
        { personId: bob, role: 'owner' },
      ]),
    )
  })
})
