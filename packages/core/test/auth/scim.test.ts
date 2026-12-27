import { describe, expect, test } from 'bun:test'
import { signInAs, trustingMethod } from './fake-method.ts'
import { browserOf, WICA, testWica } from './harness.ts'

const scim = (method: string, path: string, body?: unknown, token = 'directory-token') =>
  new Request(`${WICA}/scim/v2${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/scim+json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

async function setup() {
  return testWica({
    kind: 'sign-in',
    methods: [trustingMethod('corp')],
    scim: { token: 'directory-token', method: 'corp' },
  })
}

describe('SCIM provisioning', () => {
  test('refuses a directory without the token', async () => {
    const { fetch } = await setup()
    expect((await fetch(scim('GET', '/Users', undefined, 'wrong'))).status).toBe(401)
  })

  test('creates a person whom their first sign-in finds', async () => {
    const { fetch } = await setup()
    const created = await fetch(
      scim('POST', '/Users', {
        schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
        userName: 'ada@corp.example',
        name: { givenName: 'Ada', familyName: 'Lovelace' },
      }),
    )
    expect(created.status).toBe(201)
    const user = (await created.json()) as { id: string; displayName: string; active: boolean }
    expect(user).toMatchObject({ displayName: 'Ada Lovelace', active: true })
    const signedIn = (await (await fetch(signInAs('ada@corp.example', 'corp'))).json()) as {
      personId: string
    }
    expect(signedIn.personId).toBe(user.id)
    expect((await fetch(scim('POST', '/Users', { userName: 'ada@corp.example' }))).status).toBe(409)
    const found = (await (
      await fetch(
        scim('GET', `/Users?filter=${encodeURIComponent('userName eq "ada@corp.example"')}`),
      )
    ).json()) as { totalResults: number; Resources: { id: string }[] }
    expect(found.totalResults).toBe(1)
    expect(found.Resources[0]?.id).toBe(user.id)
  })

  test('deactivating or deleting a user ends their session and their sign-in', async () => {
    const { fetch } = await setup()
    const user = (await (await fetch(scim('POST', '/Users', { userName: 'bob' }))).json()) as {
      id: string
    }
    const browser = browserOf({ 'wica.test': fetch })
    await browser.fetch(signInAs('bob', 'corp'))
    expect((await browser.fetch(new Request(`${WICA}/auth/session`))).status).toBe(200)
    const patched = await fetch(
      scim('PATCH', `/Users/${user.id}`, {
        schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
        Operations: [{ op: 'Replace', value: { active: false } }],
      }),
    )
    expect(((await patched.json()) as { active: boolean }).active).toBe(false)
    expect((await browser.fetch(new Request(`${WICA}/auth/session`))).status).toBe(401)
    expect(await (await browser.fetch(signInAs('bob', 'corp'))).json()).toEqual({
      error: 'PersonDeactivated',
    })
    await fetch(
      scim('PUT', `/Users/${user.id}`, { userName: 'bob', displayName: 'Bob', active: true }),
    )
    expect((await browser.fetch(signInAs('bob', 'corp'))).status).toBe(200)
    expect((await fetch(scim('DELETE', `/Users/${user.id}`))).status).toBe(204)
    expect((await browser.fetch(new Request(`${WICA}/auth/session`))).status).toBe(401)
    expect((await fetch(scim('GET', '/Users/nobody'))).status).toBe(404)
  })
})

const PATCH_OP = 'urn:ietf:params:scim:api:messages:2.0:PatchOp'

/** A directory whose groups give roles in `acme`, and two provisioned users. */
async function withGroups() {
  const wica = await testWica({
    kind: 'sign-in',
    methods: [trustingMethod('corp')],
    scim: {
      token: 'directory-token',
      method: 'corp',
      groups: {
        Engineering: { organization: 'acme', role: 'member' },
        Leads: { organization: 'acme', role: 'admin' },
        Owners: { organization: 'acme', role: 'owner' },
      },
    },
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
