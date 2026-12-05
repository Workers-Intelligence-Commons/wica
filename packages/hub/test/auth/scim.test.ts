import { describe, expect, test } from 'bun:test'
import { signInAs, trustingMethod } from './fake-method.ts'
import { browserOf, HUB, testHub } from './harness.ts'

const scim = (method: string, path: string, body?: unknown, token = 'directory-token') =>
  new Request(`${HUB}/scim/v2${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/scim+json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

async function setup() {
  return testHub({
    kind: 'hub',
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
    const browser = browserOf({ 'hub.test': fetch })
    await browser.fetch(signInAs('bob', 'corp'))
    expect((await browser.fetch(new Request(`${HUB}/auth/session`))).status).toBe(200)
    const patched = await fetch(
      scim('PATCH', `/Users/${user.id}`, {
        schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
        Operations: [{ op: 'Replace', value: { active: false } }],
      }),
    )
    expect(((await patched.json()) as { active: boolean }).active).toBe(false)
    expect((await browser.fetch(new Request(`${HUB}/auth/session`))).status).toBe(401)
    expect(await (await browser.fetch(signInAs('bob', 'corp'))).json()).toEqual({
      error: 'PersonDeactivated',
    })
    await fetch(
      scim('PUT', `/Users/${user.id}`, { userName: 'bob', displayName: 'Bob', active: true }),
    )
    expect((await browser.fetch(signInAs('bob', 'corp'))).status).toBe(200)
    expect((await fetch(scim('DELETE', `/Users/${user.id}`))).status).toBe(204)
    expect((await browser.fetch(new Request(`${HUB}/auth/session`))).status).toBe(401)
    expect((await fetch(scim('GET', '/Users/nobody'))).status).toBe(404)
  })
})
